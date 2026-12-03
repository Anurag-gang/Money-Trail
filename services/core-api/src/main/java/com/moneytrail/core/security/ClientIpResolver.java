package com.moneytrail.core.security;

import jakarta.servlet.http.HttpServletRequest;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Resolves the effective client address used as the rate-limit bucket key.
 *
 * <p>Security model:</p>
 * <ul>
 *   <li>{@code X-Forwarded-For} is only honoured when the direct peer
 *       ({@link HttpServletRequest#getRemoteAddr()}) is an explicitly configured
 *       trusted proxy.</li>
 *   <li>When no trusted proxies are configured the header is ignored entirely, so a
 *       client can never influence its own bucket key.</li>
 *   <li>When the peer is trusted, the forwarded chain is walked from right to left
 *       (the direction proxies append to). The first hop that is not itself a trusted
 *       proxy is the client. Left-most values supplied by the client are therefore
 *       never trusted.</li>
 * </ul>
 *
 * <p>Trusted proxy entries may be exact addresses ({@code 10.0.0.5},
 * {@code ::1}) or CIDR blocks ({@code 10.0.0.0/8}, {@code fd00::/8}).</p>
 */
public final class ClientIpResolver {

    private static final Logger log = LoggerFactory.getLogger(ClientIpResolver.class);
    private static final String UNKNOWN = "unknown";

    private final List<CidrBlock> trustedProxies;

    public ClientIpResolver(List<String> trustedProxySpecs) {
        this.trustedProxies = parseTrustedProxies(trustedProxySpecs);
    }

    public boolean hasTrustedProxies() {
        return !trustedProxies.isEmpty();
    }

    public String resolve(HttpServletRequest request) {
        String remoteAddr = normalizeAddress(request.getRemoteAddr());
        if (remoteAddr == null) {
            return UNKNOWN;
        }
        if (trustedProxies.isEmpty() || !isTrustedProxy(remoteAddr)) {
            return remoteAddr;
        }

        List<String> forwardedChain = extractForwardedChain(request);
        if (forwardedChain.isEmpty()) {
            return remoteAddr;
        }

        String candidate = remoteAddr;
        for (int i = forwardedChain.size() - 1; i >= 0; i--) {
            String hop = forwardedChain.get(i);
            if (hop == null) {
                // Malformed hop: stop at the last known trusted address rather than
                // guessing at attacker-controlled data further to the left.
                return candidate;
            }
            if (isTrustedProxy(hop)) {
                candidate = hop;
                continue;
            }
            return hop;
        }
        return candidate;
    }

    private List<String> extractForwardedChain(HttpServletRequest request) {
        List<String> rawValues = Collections.list(request.getHeaders("X-Forwarded-For"));
        if (rawValues.isEmpty()) {
            return List.of();
        }
        List<String> chain = new ArrayList<>();
        for (String rawValue : rawValues) {
            if (rawValue == null || rawValue.isBlank()) {
                continue;
            }
            for (String part : rawValue.split(",")) {
                chain.add(normalizeAddress(part));
            }
        }
        return chain;
    }

    private boolean isTrustedProxy(String address) {
        byte[] bytes = toBytes(address);
        if (bytes == null) {
            return false;
        }
        for (CidrBlock block : trustedProxies) {
            if (block.matches(bytes)) {
                return true;
            }
        }
        return false;
    }

    private static List<CidrBlock> parseTrustedProxies(List<String> specs) {
        if (specs == null || specs.isEmpty()) {
            return List.of();
        }
        List<CidrBlock> blocks = new ArrayList<>();
        for (String spec : specs) {
            if (spec == null) {
                continue;
            }
            for (String candidate : spec.split(",")) {
                String trimmed = candidate.trim();
                if (trimmed.isEmpty()) {
                    continue;
                }
                CidrBlock block = CidrBlock.parse(trimmed);
                if (block == null) {
                    log.warn("Ignoring invalid trusted proxy entry '{}'", trimmed);
                } else {
                    blocks.add(block);
                }
            }
        }
        return List.copyOf(blocks);
    }

    /**
     * Normalizes an address literal: trims quotes/whitespace, removes an IPv6
     * bracket wrapper and an optional port, and strips any zone identifier.
     *
     * @return the normalized literal, or {@code null} when the value is not a valid
     *     IP address literal
     */
    static String normalizeAddress(String raw) {
        if (raw == null) {
            return null;
        }
        String value = raw.trim();
        if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
            value = value.substring(1, value.length() - 1).trim();
        }
        if (value.isEmpty()) {
            return null;
        }
        if (value.startsWith("[")) {
            int close = value.indexOf(']');
            if (close < 0) {
                return null;
            }
            value = value.substring(1, close);
        } else {
            int firstColon = value.indexOf(':');
            int lastColon = value.lastIndexOf(':');
            if (firstColon >= 0 && firstColon == lastColon) {
                // Single colon => IPv4 with a port suffix (e.g. 203.0.113.7:41234).
                String port = value.substring(lastColon + 1);
                if (!port.isEmpty() && port.chars().allMatch(Character::isDigit)) {
                    value = value.substring(0, lastColon);
                }
            }
        }
        int zone = value.indexOf('%');
        if (zone >= 0) {
            value = value.substring(0, zone);
        }
        value = value.trim();
        return isIpLiteral(value) ? value : null;
    }

    private static boolean isIpLiteral(String value) {
        if (value == null || value.isEmpty()) {
            return false;
        }
        boolean ipv6 = value.indexOf(':') >= 0;
        if (ipv6) {
            if (!value.matches("[0-9a-fA-F:.]+")) {
                return false;
            }
        } else if (!value.matches("\\d{1,3}(\\.\\d{1,3}){3}")) {
            return false;
        }
        try {
            InetAddress.getByName(value);
            return true;
        } catch (UnknownHostException ex) {
            return false;
        }
    }

    private static byte[] toBytes(String value) {
        try {
            return InetAddress.getByName(value).getAddress();
        } catch (UnknownHostException | IllegalArgumentException ex) {
            return null;
        }
    }

    private static final class CidrBlock {

        private final byte[] network;
        private final int prefixBits;

        private CidrBlock(byte[] network, int prefixBits) {
            this.network = network;
            this.prefixBits = prefixBits;
        }

        static CidrBlock parse(String spec) {
            String addressPart = spec;
            Integer prefix = null;
            int slash = spec.indexOf('/');
            if (slash >= 0) {
                addressPart = spec.substring(0, slash);
                String prefixPart = spec.substring(slash + 1).trim();
                try {
                    prefix = Integer.parseInt(prefixPart);
                } catch (NumberFormatException ex) {
                    return null;
                }
            }
            String normalized = normalizeAddress(addressPart);
            if (normalized == null) {
                return null;
            }
            byte[] address = toBytes(normalized);
            if (address == null) {
                return null;
            }
            int maxBits = address.length * 8;
            int effectivePrefix = prefix == null ? maxBits : prefix;
            if (effectivePrefix < 0 || effectivePrefix > maxBits) {
                return null;
            }
            return new CidrBlock(address, effectivePrefix);
        }

        boolean matches(byte[] candidate) {
            if (candidate.length != network.length) {
                return false;
            }
            int remaining = prefixBits;
            for (int i = 0; i < network.length && remaining > 0; i++) {
                int bits = Math.min(8, remaining);
                int mask = (0xFF << (8 - bits)) & 0xFF;
                if ((network[i] & mask) != (candidate[i] & mask)) {
                    return false;
                }
                remaining -= bits;
            }
            return true;
        }
    }
}
