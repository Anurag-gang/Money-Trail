package com.moneytrail.core.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

class ClientIpResolverTest {

    private static MockHttpServletRequest request(String remoteAddr) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/auth/login");
        request.setRemoteAddr(remoteAddr);
        return request;
    }

    @Test
    void withoutTrustedProxiesForwardedHeaderIsIgnored() {
        ClientIpResolver resolver = new ClientIpResolver(List.of());
        MockHttpServletRequest request = request("203.0.113.7");
        request.addHeader("X-Forwarded-For", "198.51.100.1");

        assertThat(resolver.hasTrustedProxies()).isFalse();
        assertThat(resolver.resolve(request)).isEqualTo("203.0.113.7");
    }

    @Test
    void untrustedPeerCannotSpoofForwardedHeader() {
        ClientIpResolver resolver = new ClientIpResolver(List.of("10.0.0.0/8"));
        MockHttpServletRequest request = request("203.0.113.7");
        request.addHeader("X-Forwarded-For", "198.51.100.1");

        assertThat(resolver.resolve(request)).isEqualTo("203.0.113.7");
    }

    @Test
    void trustedProxyUsesForwardedClientAddress() {
        ClientIpResolver resolver = new ClientIpResolver(List.of("10.0.0.5"));
        MockHttpServletRequest request = request("10.0.0.5");
        request.addHeader("X-Forwarded-For", "198.51.100.1");

        assertThat(resolver.resolve(request)).isEqualTo("198.51.100.1");
    }

    @Test
    void trustedProxyIgnoresClientSuppliedLeftmostValue() {
        ClientIpResolver resolver = new ClientIpResolver(List.of("10.0.0.5"));
        MockHttpServletRequest request = request("10.0.0.5");
        // The client sent "6.6.6.6"; the proxy appended the real peer 198.51.100.1.
        request.addHeader("X-Forwarded-For", "6.6.6.6, 198.51.100.1");

        assertThat(resolver.resolve(request)).isEqualTo("198.51.100.1");
    }

    @Test
    void multiHopChainWalksRightToLeftPastTrustedProxies() {
        ClientIpResolver resolver = new ClientIpResolver(List.of("10.0.0.0/8", "192.168.0.0/16"));
        MockHttpServletRequest request = request("10.0.0.5");
        request.addHeader("X-Forwarded-For", "6.6.6.6, 198.51.100.1, 192.168.4.9");

        assertThat(resolver.resolve(request)).isEqualTo("198.51.100.1");
    }

    @Test
    void malformedForwardedHopFallsBackToTrustedPeer() {
        ClientIpResolver resolver = new ClientIpResolver(List.of("10.0.0.5"));
        MockHttpServletRequest request = request("10.0.0.5");
        request.addHeader("X-Forwarded-For", "198.51.100.1, not-an-ip");

        assertThat(resolver.resolve(request)).isEqualTo("10.0.0.5");
    }

    @Test
    void forwardedValueWithWhitespacePortAndQuotesIsNormalized() {
        ClientIpResolver resolver = new ClientIpResolver(List.of("10.0.0.5"));
        MockHttpServletRequest request = request("10.0.0.5");
        request.addHeader("X-Forwarded-For", " \"198.51.100.1:41234\" ");

        assertThat(resolver.resolve(request)).isEqualTo("198.51.100.1");
    }

    @Test
    void multipleForwardedHeaderLinesAreCombinedInOrder() {
        ClientIpResolver resolver = new ClientIpResolver(List.of("10.0.0.5"));
        MockHttpServletRequest request = request("10.0.0.5");
        request.addHeader("X-Forwarded-For", "6.6.6.6");
        request.addHeader("X-Forwarded-For", "198.51.100.1");

        assertThat(resolver.resolve(request)).isEqualTo("198.51.100.1");
    }

    @Test
    void ipv6PeerIsMatchedAgainstExactAddressAndCidr() {
        ClientIpResolver exact = new ClientIpResolver(List.of("::1"));
        MockHttpServletRequest exactRequest = request("0:0:0:0:0:0:0:1");
        exactRequest.addHeader("X-Forwarded-For", "2001:db8::7");
        assertThat(exact.resolve(exactRequest)).isEqualTo("2001:db8::7");

        ClientIpResolver cidr = new ClientIpResolver(List.of("fd00::/8"));
        MockHttpServletRequest cidrRequest = request("fd12:3456::1");
        cidrRequest.addHeader("X-Forwarded-For", "2001:db8::7");
        assertThat(cidr.resolve(cidrRequest)).isEqualTo("2001:db8::7");
    }

    @Test
    void invalidTrustedProxyEntriesAreIgnored() {
        ClientIpResolver resolver = new ClientIpResolver(List.of("", "  ", "not-an-ip", "10.0.0.0/99"));

        assertThat(resolver.hasTrustedProxies()).isFalse();
    }

    @Test
    void missingRemoteAddressYieldsUnknown() {
        ClientIpResolver resolver = new ClientIpResolver(List.of());
        MockHttpServletRequest request = request(null);

        assertThat(resolver.resolve(request)).isEqualTo("unknown");
    }
}
