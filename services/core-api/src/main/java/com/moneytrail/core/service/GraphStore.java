package com.moneytrail.core.service;

import com.moneytrail.core.web.dto.GraphRebuildResponse;
import com.moneytrail.core.web.dto.NetworkGraphResponse;

/**
 * Projection boundary for the account/transaction graph.
 *
 * <p>The default implementation builds the projection directly from PostgreSQL so the platform
 * works without a running Neo4j Community instance. When Neo4j is available the same contract can
 * be backed by a Cypher projection without changing the web layer.</p>
 */
public interface GraphStore {

    NetworkGraphResponse graph(GraphQuery query);

    GraphRebuildResponse rebuild();
}
