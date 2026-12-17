function xmlEscape(v) {
    if (v === null || v === undefined)
        return '';
    return String(v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
export class GraphDataService {
    store;
    constructor(store) {
        this.store = store;
    }
    /**
     * Generates a complete directed internal link graph with topological metrics,
     * in/out degrees, and iterative PageRank link equity distribution.
     */
    buildInternalLinkGraph(crawlId) {
        const pages = this.store.allPages(crawlId);
        const crawl = this.store.getCrawl(crawlId);
        const seedUrl = crawl?.options.startUrl ?? (pages[0]?.url || '');
        const pageByUrl = new Map();
        for (const p of pages) {
            pageByUrl.set(p.url, p);
            if (p.finalUrl && p.finalUrl !== p.url) {
                pageByUrl.set(p.finalUrl, p);
            }
        }
        const allLinks = this.store.allLinks(crawlId);
        const internalEdges = [];
        const inDegreeMap = new Map();
        const outDegreeMap = new Map();
        const outlinksBySource = new Map();
        const inlinksByTarget = new Map();
        for (const p of pages) {
            inDegreeMap.set(p.url, 0);
            outDegreeMap.set(p.url, 0);
            outlinksBySource.set(p.url, new Set());
            inlinksByTarget.set(p.url, []);
        }
        const seenEdges = new Set();
        for (const l of allLinks) {
            if (!l.internal)
                continue;
            const src = l.from;
            const tgt = l.to;
            if (!pageByUrl.has(src))
                continue;
            const edgeKey = `${src}->${tgt}`;
            if (!seenEdges.has(edgeKey)) {
                seenEdges.add(edgeKey);
                internalEdges.push({
                    source: src,
                    target: tgt,
                    internal: true,
                    anchorText: null,
                    weight: 1,
                });
                outDegreeMap.set(src, (outDegreeMap.get(src) ?? 0) + 1);
                outlinksBySource.get(src)?.add(tgt);
                if (pageByUrl.has(tgt)) {
                    inDegreeMap.set(tgt, (inDegreeMap.get(tgt) ?? 0) + 1);
                    inlinksByTarget.get(tgt)?.push(src);
                }
            }
        }
        // Iterative PageRank Calculation (Damping factor 0.85, 20 iterations) - 100% in-memory
        const n = pages.length;
        const pageRankMap = new Map();
        const d = 0.85;
        if (n > 0) {
            const initialScore = 1.0 / n;
            for (const p of pages) {
                pageRankMap.set(p.url, initialScore);
            }
            for (let iter = 0; iter < 20; iter++) {
                const nextScores = new Map();
                let sinkContribution = 0;
                for (const p of pages) {
                    const outDegree = outlinksBySource.get(p.url)?.size ?? 0;
                    if (outDegree === 0) {
                        sinkContribution += (pageRankMap.get(p.url) ?? 0) / n;
                    }
                }
                for (const p of pages) {
                    let sumIn = 0;
                    const inlinks = inlinksByTarget.get(p.url) ?? [];
                    for (const fromUrl of inlinks) {
                        if (pageByUrl.has(fromUrl)) {
                            const fromOutDegree = outlinksBySource.get(fromUrl)?.size ?? 1;
                            if (fromOutDegree > 0) {
                                sumIn += (pageRankMap.get(fromUrl) ?? 0) / fromOutDegree;
                            }
                        }
                    }
                    const newScore = (1 - d) / n + d * (sumIn + sinkContribution);
                    nextScores.set(p.url, newScore);
                }
                for (const [url, score] of nextScores) {
                    pageRankMap.set(url, score);
                }
            }
            // Normalize PageRank so max score = 1.0 for easy visual scaling
            let maxScore = 0;
            for (const score of pageRankMap.values()) {
                if (score > maxScore)
                    maxScore = score;
            }
            if (maxScore > 0) {
                for (const [url, score] of pageRankMap) {
                    pageRankMap.set(url, Math.round((score / maxScore) * 1000) / 1000);
                }
            }
        }
        // Build GraphNodes
        const nodes = pages.map((p) => {
            let hostname = '';
            let path = '/';
            try {
                const u = new URL(p.url);
                hostname = u.hostname;
                path = u.pathname;
            }
            catch { }
            const customLabel = this.store.getPageCustomLabel(crawlId, p.url);
            const label = customLabel || hostname || path || p.url;
            const inDeg = inDegreeMap.get(p.url) ?? 0;
            const outDeg = outDegreeMap.get(p.url) ?? 0;
            const isSeed = p.url === seedUrl || p.depth === 0;
            const isOrphan = !isSeed && inDeg === 0;
            // Check if this page has broken outlinks
            let hasBrokenOutlinks = false;
            const outlinks = outlinksBySource.get(p.url);
            if (outlinks) {
                for (const tgt of outlinks) {
                    const tgtPage = pageByUrl.get(tgt);
                    if (tgtPage && (tgtPage.statusCode ?? 0) >= 400) {
                        hasBrokenOutlinks = true;
                        break;
                    }
                }
            }
            return {
                id: p.url,
                url: p.url,
                label,
                hostname,
                customLabel,
                path,
                statusCode: p.statusCode,
                outcome: p.outcome,
                depth: p.depth,
                wordCount: p.wordCount,
                inDegree: inDeg,
                outDegree: outDeg,
                pageRank: pageRankMap.get(p.url) ?? 0,
                isSeed,
                isOrphan,
                hasBrokenOutlinks,
            };
        });
        const totalInDegree = nodes.reduce((acc, node) => acc + node.inDegree, 0);
        const totalOutDegree = nodes.reduce((acc, node) => acc + node.outDegree, 0);
        const maxDepth = nodes.reduce((max, node) => Math.max(max, node.depth), 0);
        const orphanCount = nodes.filter((node) => node.isOrphan).length;
        const density = n > 1 ? internalEdges.length / (n * (n - 1)) : 0;
        return {
            crawlId,
            nodes,
            edges: internalEdges,
            stats: {
                nodeCount: nodes.length,
                edgeCount: internalEdges.length,
                avgInDegree: n > 0 ? Math.round((totalInDegree / n) * 10) / 10 : 0,
                avgOutDegree: n > 0 ? Math.round((totalOutDegree / n) * 10) / 10 : 0,
                density: Math.round(density * 10000) / 10000,
                maxDepth,
                orphanCount,
            },
        };
    }
    /**
     * Constructs a hierarchal directory path tree starting from the crawl origin.
     */
    buildHierarchyTree(crawlId) {
        const pages = this.store.allPages(crawlId);
        const crawl = this.store.getCrawl(crawlId);
        const rootUrl = crawl?.options.startUrl ?? (pages[0]?.url || 'https://localhost');
        let origin = 'https://localhost';
        try {
            origin = new URL(rootUrl).origin;
        }
        catch { }
        const rootTreeNode = {
            url: origin + '/',
            path: '/',
            segment: '/',
            statusCode: 200,
            depth: 0,
            inlinkCount: 0,
            children: [],
        };
        const depthHistogram = {};
        for (const p of pages) {
            depthHistogram[p.depth] = (depthHistogram[p.depth] ?? 0) + 1;
            let parsed;
            try {
                parsed = new URL(p.url);
            }
            catch {
                continue;
            }
            if (parsed.pathname === '/' || parsed.pathname === '') {
                rootTreeNode.url = p.url;
                rootTreeNode.statusCode = p.statusCode;
                continue;
            }
            const segments = parsed.pathname.split('/').filter(Boolean);
            let currentNode = rootTreeNode;
            let accumulatedPath = '';
            for (let i = 0; i < segments.length; i++) {
                const seg = segments[i];
                accumulatedPath += '/' + seg;
                const isLeaf = i === segments.length - 1;
                let child = currentNode.children.find((c) => c.segment === seg);
                if (!child) {
                    child = {
                        url: isLeaf ? p.url : `${origin}${accumulatedPath}/`,
                        path: accumulatedPath,
                        segment: seg,
                        statusCode: isLeaf ? p.statusCode : null,
                        depth: isLeaf ? p.depth : i + 1,
                        inlinkCount: 0,
                        children: [],
                    };
                    currentNode.children.push(child);
                }
                else if (isLeaf) {
                    child.url = p.url;
                    child.statusCode = p.statusCode;
                    child.depth = p.depth;
                }
                currentNode = child;
            }
        }
        return {
            crawlId,
            rootUrl,
            tree: rootTreeNode,
            depthHistogram,
            totalNodes: pages.length,
        };
    }
    /**
     * Generates a detailed orphan page report identifying isolated pages
     * that receive 0 inbound internal links from other crawled pages.
     */
    getOrphanReport(crawlId) {
        const pages = this.store.allPages(crawlId);
        const crawl = this.store.getCrawl(crawlId);
        const seedUrl = crawl?.options.startUrl ?? (pages[0]?.url || '');
        const allLinks = this.store.allLinks(crawlId);
        const inlinksSet = new Set();
        for (const l of allLinks) {
            if (l.internal)
                inlinksSet.add(l.to);
        }
        const orphans = [];
        for (const p of pages) {
            if (p.url === seedUrl || p.depth === 0)
                continue;
            if (!inlinksSet.has(p.url) && (!p.finalUrl || !inlinksSet.has(p.finalUrl))) {
                orphans.push({
                    url: p.url,
                    depth: p.depth,
                    statusCode: p.statusCode,
                    title: p.title,
                    wordCount: p.wordCount,
                });
            }
        }
        const totalEvaluated = pages.length;
        const orphanRatio = totalEvaluated > 0 ? Math.round((orphans.length / totalEvaluated) * 1000) / 1000 : 0;
        return {
            crawlId,
            orphans,
            totalEvaluated,
            orphanRatio,
        };
    }
    /**
     * Identifies broken link sinkholes (4xx/5xx targets) and clusters
     * all referring source pages and anchor texts pointing to them.
     */
    getBrokenLinkClusters(crawlId) {
        const pages = this.store.allPages(crawlId);
        const pageByUrl = new Map();
        for (const p of pages) {
            pageByUrl.set(p.url, p);
            if (p.finalUrl && p.finalUrl !== p.url) {
                pageByUrl.set(p.finalUrl, p);
            }
        }
        const allLinks = this.store.allLinks(crawlId);
        const clusterMap = new Map();
        let totalBrokenLinks = 0;
        for (const l of allLinks) {
            if (!l.internal)
                continue;
            const targetPage = pageByUrl.get(l.to);
            const status = targetPage ? targetPage.statusCode : null;
            if (targetPage && (status ?? 0) >= 400) {
                totalBrokenLinks++;
                let cluster = clusterMap.get(l.to);
                if (!cluster) {
                    cluster = { targetStatus: status, sources: new Map() };
                    clusterMap.set(l.to, cluster);
                }
                if (!cluster.sources.has(l.from)) {
                    cluster.sources.set(l.from, null);
                }
            }
        }
        const clusters = [];
        for (const [targetUrl, data] of clusterMap.entries()) {
            const sourcesList = Array.from(data.sources.entries()).map(([sourceUrl, anchorText]) => ({
                sourceUrl,
                anchorText,
            }));
            clusters.push({
                targetUrl,
                targetStatus: data.targetStatus,
                inboundCount: sourcesList.length,
                sources: sourcesList,
            });
        }
        clusters.sort((a, b) => b.inboundCount - a.inboundCount);
        return {
            crawlId,
            totalBrokenLinks,
            distinctBrokenTargets: clusters.length,
            clusters,
        };
    }
    /**
     * Computes a structural topological comparison between two crawl runs:
     * added/removed nodes, added/removed links, and internal PageRank/inlink shifts.
     */
    compareGraphs(baseCrawlId, targetCrawlId) {
        const baseGraph = this.buildInternalLinkGraph(baseCrawlId);
        const targetGraph = this.buildInternalLinkGraph(targetCrawlId);
        const baseNodeUrls = new Set(baseGraph.nodes.map((n) => n.id));
        const targetNodeUrls = new Set(targetGraph.nodes.map((n) => n.id));
        const addedNodes = [...targetNodeUrls].filter((u) => !baseNodeUrls.has(u));
        const removedNodes = [...baseNodeUrls].filter((u) => !targetNodeUrls.has(u));
        const baseEdgeKeys = new Set(baseGraph.edges.map((e) => `${e.source}-->${e.target}`));
        const targetEdgeKeys = new Set(targetGraph.edges.map((e) => `${e.source}-->${e.target}`));
        const addedEdges = [];
        for (const e of targetGraph.edges) {
            if (!baseEdgeKeys.has(`${e.source}-->${e.target}`)) {
                addedEdges.push({ source: e.source, target: e.target });
            }
        }
        const removedEdges = [];
        for (const e of baseGraph.edges) {
            if (!targetEdgeKeys.has(`${e.source}-->${e.target}`)) {
                removedEdges.push({ source: e.source, target: e.target });
            }
        }
        const baseInDegree = new Map(baseGraph.nodes.map((n) => [n.id, n.inDegree]));
        const targetInDegree = new Map(targetGraph.nodes.map((n) => [n.id, n.inDegree]));
        const centralityShifts = [];
        for (const url of targetNodeUrls) {
            const bDeg = baseInDegree.get(url) ?? 0;
            const tDeg = targetInDegree.get(url) ?? 0;
            if (bDeg !== tDeg) {
                centralityShifts.push({
                    url,
                    baseInDegree: bDeg,
                    targetInDegree: tDeg,
                    diff: tDeg - bDeg,
                });
            }
        }
        centralityShifts.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
        return {
            baseCrawlId,
            targetCrawlId,
            addedNodes,
            removedNodes,
            addedEdges,
            removedEdges,
            centralityShifts,
            summary: {
                baseNodeCount: baseGraph.nodes.length,
                targetNodeCount: targetGraph.nodes.length,
                addedNodeCount: addedNodes.length,
                removedNodeCount: removedNodes.length,
                addedEdgeCount: addedEdges.length,
                removedEdgeCount: removedEdges.length,
            },
        };
    }
    // --- Graph Serializers (GraphML, GEXF, Cytoscape JSON) ---
    /**
     * Serializes graph into standard XML GraphML format compatible with Gephi,
     * yEd, NetworkX, and graph databases.
     */
    exportGraphML(graph) {
        const keys = [
            `<key id="d0" for="node" attr.name="label" attr.type="string"/>`,
            `<key id="d1" for="node" attr.name="path" attr.type="string"/>`,
            `<key id="d2" for="node" attr.name="statusCode" attr.type="int"/>`,
            `<key id="d3" for="node" attr.name="depth" attr.type="int"/>`,
            `<key id="d4" for="node" attr.name="inDegree" attr.type="int"/>`,
            `<key id="d5" for="node" attr.name="outDegree" attr.type="int"/>`,
            `<key id="d6" for="node" attr.name="pageRank" attr.type="double"/>`,
            `<key id="d7" for="node" attr.name="isOrphan" attr.type="boolean"/>`,
            `<key id="d8" for="edge" attr.name="weight" attr.type="double"/>`,
        ].join('\n  ');
        const nodeTags = graph.nodes
            .map((n) => `  <node id="${xmlEscape(n.id)}">
    <data key="d0">${xmlEscape(n.label)}</data>
    <data key="d1">${xmlEscape(n.path)}</data>
    <data key="d2">${n.statusCode ?? 0}</data>
    <data key="d3">${n.depth}</data>
    <data key="d4">${n.inDegree}</data>
    <data key="d5">${n.outDegree}</data>
    <data key="d6">${n.pageRank}</data>
    <data key="d7">${n.isOrphan ? 'true' : 'false'}</data>
  </node>`)
            .join('\n');
        let edgeId = 0;
        const edgeTags = graph.edges
            .map((e) => `  <edge id="e${edgeId++}" source="${xmlEscape(e.source)}" target="${xmlEscape(e.target)}">\n    <data key="d8">${e.weight}</data>\n  </edge>`)
            .join('\n');
        return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Call-a-Crawl by Webline Cloud · Created by Navneet Kumar (https://whoisnavneet.com) -->
<graphml xmlns="http://graphml.graphdrawing.org/xmlns"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://graphml.graphdrawing.org/xmlns
  http://graphml.graphdrawing.org/xmlns/1.0/graphml.xsd">
  ${keys}
  <graph id="Call-a-Crawl-${graph.crawlId}" edgedefault="directed">
${nodeTags}
${edgeTags}
  </graph>
</graphml>`;
    }
    /**
     * Serializes graph into standard GEXF (Graph Exchange XML Format) for Gephi.
     */
    exportGEXF(graph) {
        const nodeAttrs = [
            `<attribute id="0" title="path" type="string"/>`,
            `<attribute id="1" title="statusCode" type="integer"/>`,
            `<attribute id="2" title="depth" type="integer"/>`,
            `<attribute id="3" title="inDegree" type="integer"/>`,
            `<attribute id="4" title="outDegree" type="integer"/>`,
            `<attribute id="5" title="pageRank" type="float"/>`,
            `<attribute id="6" title="isOrphan" type="boolean"/>`,
        ].join('\n      ');
        const nodeTags = graph.nodes
            .map((n) => `      <node id="${xmlEscape(n.id)}" label="${xmlEscape(n.label)}">
        <attvalues>
          <attvalue for="0" value="${xmlEscape(n.path)}"/>
          <attvalue for="1" value="${n.statusCode ?? 0}"/>
          <attvalue for="2" value="${n.depth}"/>
          <attvalue for="3" value="${n.inDegree}"/>
          <attvalue for="4" value="${n.outDegree}"/>
          <attvalue for="5" value="${n.pageRank}"/>
          <attvalue for="6" value="${n.isOrphan ? 'true' : 'false'}"/>
        </attvalues>
      </node>`)
            .join('\n');
        let edgeId = 0;
        const edgeTags = graph.edges
            .map((e) => `      <edge id="${edgeId++}" source="${xmlEscape(e.source)}" target="${xmlEscape(e.target)}" weight="${e.weight}"/>`)
            .join('\n');
        return `<?xml version="1.0" encoding="UTF-8"?>
<gexf xmlns="http://www.gexf.net/1.2draft" version="1.2">
  <meta lastmodifieddate="${new Date().toISOString().slice(0, 10)}">
    <creator>Call-a-Crawl by Webline Cloud · Created by Navneet Kumar (https://whoisnavneet.com)</creator>
    <description>Internal Link Topology</description>
  </meta>
  <graph defaultedgetype="directed" mode="static">
    <attributes class="node">
      ${nodeAttrs}
    </attributes>
    <nodes>
${nodeTags}
    </nodes>
    <edges>
${edgeTags}
    </edges>
  </graph>
</gexf>`;
    }
    /**
     * Serializes graph into standard Cytoscape.js JSON structure:
     * `{ elements: { nodes: [...], edges: [...] } }`.
     */
    exportCytoscapeJson(graph) {
        return {
            elements: {
                nodes: graph.nodes.map((n) => ({
                    data: {
                        id: n.id,
                        label: n.label,
                        path: n.path,
                        statusCode: n.statusCode,
                        outcome: n.outcome,
                        depth: n.depth,
                        wordCount: n.wordCount,
                        inDegree: n.inDegree,
                        outDegree: n.outDegree,
                        pageRank: n.pageRank,
                        isSeed: n.isSeed,
                        isOrphan: n.isOrphan,
                        hasBrokenOutlinks: n.hasBrokenOutlinks,
                    },
                })),
                edges: graph.edges.map((e, idx) => ({
                    data: {
                        id: `edge_${idx}`,
                        source: e.source,
                        target: e.target,
                        weight: e.weight,
                    },
                })),
            },
            stats: graph.stats,
        };
    }
}
