"""Illustrations and task instructions shared by the website and report previews."""
from html import escape

# Native dimensions reserve space while the browser lazy-loads the archive.
screens = {
 'overview': (1916,910,'Overview with the target URL, crawl presets and Start Crawl'),
 'options': (1583,588,'Crawl limits, seed URLs and custom CSS extraction rules'),
 'workspace': (516,337,'A completed 2,000-page crawl with shortcuts to results, graph and audit'),
 'audit': (1892,973,'An exported IsItFree audit with a health score and findings by URL'),
 'graph': (1900,953,'Internal Link Graph with page status colors and density controls'),
 'limits': (1577,222,'Desktop controls for page count, depth, concurrency and request delay'),
 'inventory': (1906,952,'Website Assets showing image URLs, source pages and missing alt text'),
 'network': (1562,750,'HTTP Inspector with status codes, request URLs and latency'),
 'mapper': (1912,933,'Advanced Tools with a list of URLs discovered by Domain Mapper'),
 'export': (405,497,'Export Report menu for CSV, Excel, JSON, PDF and HTML'),
 'workbooks': (396,492,'Separate workbooks for technical issues and website assets'),
 'formats': (440,537,'Graph, Markdown, portable archive and network export formats'),
 'schedule': (1905,956,'Recurring crawl schedules and webhook notification settings'),
 'backup': (1572,366,'SQLite database export and snapshot controls'),
 'connector': (1897,948,'External database connection settings and SQL export'),
 'hosts': (1917,945,'Network and host policies for the local server'),
 'memory': (1917,972,'Session memory usage and configurable RAM budgets'),
}
previews = dict(crawl='overview',audit='audit',links='graph',inspect='inventory',
                extract='mapper',export='export',workspace='schedule')
note = '<p class="version-note">Screenshots show desktop v0.7.0. Instructions follow v0.9.2. Some labels and layouts have changed. Select an image to enlarge it.</p>'

def shot(key):
    width,height,caption=screens[key]
    return f'''<figure class="app-shot"><button type="button" class="shot-open" aria-label="Enlarge {escape(caption)}"><span class="shot-frame"><img width="{width}" height="{height}" src="/screens/{key}.webp" loading="lazy" alt="{escape(caption)}"></span></button><figcaption>{escape(caption)}</figcaption></figure>'''

def guide(online):
    chapters=[
      ('online','Read your online report',online,[]),
      ('crawl','Start your first desktop crawl','''<ol>
<li><a href="/download/">Download the app</a> and follow the <a href="/get-started/">installation guide</a> for your operating system. Open <b>Overview</b> and enter the same URL you checked online. The desktop app starts a new crawl. It does not import your browser report.</li>
<li>Choose <b>Quick Scan</b> for up to 50 pages. Open <b>Crawl Options</b> to check the host, maximum depth and request delay. Start with one host you have permission to crawl and keep <b>Respect robots.txt</b> enabled.</li>
<li>Select <b>Start Crawl</b>. Watch the evaluated page count, then choose <b>Open Workspace</b>. Filter Results Explorer by outcome before treating skipped pages as missing content.</li>
</ol><p>For a larger site, choose Standard Audit (500) or Deep Crawl (2,000), or set a custom page limit. A limit is a ceiling. Discovery may stop earlier if no more pages are reachable.</p>''',['overview','limits','workspace']),
      ('audit','Investigate a low score','''<p>In <b>Crawl workspace → Technical SEO Audit</b>, filter by severity and category. Open an affected URL and read the evidence before making a change. For repeated title issues, export the page inventory and group rows by title to identify a shared template.</p>
<p>For example, the IsItFree report below shows successful HTTP responses alongside heading and title findings. A page can load successfully and still need work. The desktop audit uses different checks from the online score. Compare desktop runs with the same settings.</p>''',['audit']),
      ('links','Find pages with few incoming links','''<p>Open <b>Internal Link Graph</b>. Select a page, then inspect incoming links. Switch to Directory Tree for the URL hierarchy or PageRank for relative importance within this crawl.</p>
<p>Open <b>Orphan Pages</b> and verify candidates against your sitemap or seed URLs. A depth limit can hide a linking page. Repeat with broader coverage before changing navigation. Use <b>Broken Clusters</b> to look for shared broken destinations.</p>''',['graph']),
      ('inspect','Trace images and failed requests','''<p>In <b>Website Assets</b>, choose Images and <b>Missing Alt Text Only</b>. Open the source page, check the image in context and update its template. Describe meaningful images. Use an empty alt attribute for purely decorative images.</p>
<p>For a URL that could not be scored, open <b>Activity &amp; Network Logs</b>. Filter by status and compare the request URL, response and latency. For rate limits, lower concurrency and increase the delay. Respect access restrictions. Remove sensitive request data before sharing logs.</p>''',['inventory','network']),
      ('extract','Check a JavaScript page or extract fields','''<p>Open <b>Advanced Tools</b>, enter a URL and select <b>Extract Page</b>. Review the raw HTML and metadata. If content appears only in a browser, install Chromium using the <a href="/get-started/">setup guide</a>, enable <b>Force Chromium</b>, set a wait selector such as <code>main h1</code> and extract again.</p>
<p>Choose <b>Map Domain URLs</b> for a URL list. For repeated fields, go to <b>Overview → Crawl Options → Advanced Crawl Settings</b>, add an extraction rule and try a selector such as <code>article h1</code>. Test it on a small set of seed URLs before increasing the page limit.</p>''',['mapper','options']),
      ('export','Choose an export','''<p>Open a saved crawl and select <b>Export Report</b>. Choose PDF for a summary, HTML for an interactive report or CSV for a page list. PDF generation needs Chromium.</p>
<p>Choose the Excel workbook for multiple sheets, GraphML or GEXF for graph tools, and HAR for network analysis. Use a <b>.wcrawl</b> archive to reopen a crawl via <b>Seeds &amp; Archive Bundle</b>. Keep archives private because they can include logs and page data.</p>''',['export','workbooks','formats']),
      ('workspace','Check fixes on a schedule','''<p>Keep the first desktop crawl as a baseline. After publishing fixes, repeat the crawl with the same URL and limits. Under <b>Technical SEO Audit → Compare Audits</b>, select the earlier run. Check new, persistent and resolved findings. Use Historical Graph Diff to review link changes.</p>
<p>For regular checks, open <b>Settings → Schedules &amp; Webhooks → New Schedule</b>. Set a name, target and frequency. Keep the local service running. To receive notifications, configure a webhook, test delivery and save the settings.</p>''',['schedule']),
      ('settings','Manage local data and resources','''<p>Under <b>Settings → SQLite Storage</b>, make a snapshot before changing data. Export the database for a separate backup. The table browser and read-only SQL console let you inspect stored records.</p>
<p>To copy data to PostgreSQL or MySQL, open <b>External DB</b>, test the connection and check the destination before syncing. Leave the server on localhost for personal use. If memory is tight, reduce the crawl size and review <b>RAM &amp; Memory</b>.</p>''',['backup','connector','hosts','memory'])
    ]
    menu=''.join(f'<a href="#{key}">{label}</a>' for key,label,_,_ in chapters)
    body=''
    for i,(key,label,copy,images) in enumerate(chapters,1):
        gallery=''.join(shot(name) for name in images)
        body+=f'<section id="{key}"><small class="eyebrow">Step {i:02}</small><h2>{label}</h2>{copy}<div class="gallery {key}">{gallery}</div></section>'
    return f'''<div class="manual"><aside><strong>On this page</strong>{menu}<a href="/troubleshooting/">Troubleshooting ↗</a></aside><div>{body}
    <div class="row"><a class="button" href="/download/">Download the desktop app</a><a href="/features/">Explore all features</a></div></div></div>'''
