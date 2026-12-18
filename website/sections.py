"""Static site sections shared across routes."""
from guide import shot, previews
from html import escape

def site_map():
    # Each edge connects the corresponding keyboard-accessible route links.
    nodes=[(215,45,'/','Home'),(80,145,'/features/','Features'),(215,145,'/tools/','Tools'),(350,145,'/download/','Download'),(80,245,'/docs/','Docs'),(215,245,'/get-started/','Install'),(350,245,'/troubleshooting/','Help')]
    svg='<svg viewBox="0 0 430 300" role="group" aria-label="Explore the website by following internal links">'
    for a,b in [(0,1),(0,2),(0,3),(1,4),(3,5),(3,6),(4,5),(5,6)]:
        x,y,*_=nodes[a]
        u,v,*_=nodes[b]
        svg+=f'<path d="M{x} {y} C{x} {(y+v)/2} {u} {(y+v)/2} {u} {v}"/>'
    for x,y,path,name in nodes:
        svg+=f'<a href="{path}" aria-label="{name}"><rect x="{x-55}" y="{y-19}" width="110" height="38" rx="5"/><text x="{x}" y="{y+5}" text-anchor="middle">{name}</text></a>'
    return '<figure class="map"><figcaption>Internal links <span>crawl.webline.cloud</span></figcaption>'+svg+'</svg><small>Choose a page to open it.</small></figure>'

features=[
 ('Technical SEO audits','Find pages with missing titles, conflicting canonicals, duplicate content and broken internal links. Open the affected URL to see what triggered the finding.'),
 ('Internal link graph','Trace how pages connect to each other. Compare incoming links and look for pages without an internal path from the homepage.'),
 ('JavaScript rendering','Use Playwright Chromium to read content that appears after scripts run. Browser rendering requires a separate Chromium download.'),
 ('Page extraction','Open Advanced Tools to extract a single page. For a catalog, use CSS selectors in Advanced Crawl Settings to collect fields such as product names and SKUs.'),
 ('Schedules and crawl history','Save crawls in local SQLite and schedule repeat checks. Keep the app running for scheduled jobs. Compare results after a site update.'),
 ('Website assets and logs','Inspect images, scripts, stylesheets and other resources. Review request status and activity together to understand why a page was skipped.'),
 ('Reports and exports','Share a PDF report, sort issues in Excel or CSV, or process JSON in another tool. Export GraphML for link analysis and HAR for network records. PDF export needs Chromium.'),
 ('Scope and storage','Discover URLs from sitemaps, set depth and concurrency, and include authorized subdomains. Use the optional database connector to sync selected data outside your machine.')]
def feature_list(items):
    return '<dl class="features">'+''.join(f'<dt>{name}</dt><dd>{info}</dd>' for name,info in items)+'</dl>'

def compare():
    rows=[('Page limit','1 for SEO, up to 25 per crawl','Set in crawl configuration'),('Daily starts','5 shared worldwide','No online quota'),('Website scope','One HTTPS origin','Configurable subdomains'),('Rendering','Source HTML','HTML and optional Chromium'),('History','Current tab','Local SQLite'),('Exports','Copy or print to PDF','CSV, XLSX, JSON, PDF, GraphML, HAR')]
    return '<table><caption>Online checker and desktop app</caption><thead><tr><th>Capability</th><th>Online</th><th>Desktop</th></tr></thead><tbody>'+''.join(f'<tr><th scope="row">{k}</th><td>{a}</td><td>{b}</td></tr>' for k,a,b in rows)+'</tbody></table>'

def cmd(s):
    return '<div class="command"><pre><code>'+escape(s)+'</code></pre></div>'

def installation(release):
    sections=''
    platforms=[
        ('Windows','Windows-x64','PowerShell','Get-FileHash -Algorithm SHA256','.\\start.cmd','.\\bin\\node.exe','Invoke-RestMethod http://127.0.0.1:3001/api/health','Choose x64 for an Intel or AMD 64-bit PC. Use Extract All, then open PowerShell in the folder containing start.cmd.'),
        ('Linux','Linux-x64','Terminal','sha256sum','sh start.sh','./bin/node','curl -fsS http://127.0.0.1:3001/api/health','Run uname -m. Choose x64 for x86_64 or arm64 for aarch64. Extract the ZIP and open a terminal in the folder containing start.sh.'),
        ('macOS','macOS-arm64','Terminal','shasum -a 256','sh start.sh','./bin/node','curl -fsS http://127.0.0.1:3001/api/health','Check About This Mac. Choose arm64 for Apple silicon or x64 for Intel. Extract the ZIP and open Terminal in the folder containing start.sh.')]
    for os,edition,shell,check,start,node,health,hint in platforms:
        archives=[edition]+({'Linux':['Linux-arm64'],'macOS':['macOS-x64']}.get(os,[]))
        hashes=''.join(cmd(f'{check} Call-a-Crawl-0.9.2-{a}-Standalone.zip') for a in archives)
        sections+=f'''<section data-system="{os}"><h2>{os} standalone</h2><p>{hint}</p>
<h3>Verify the ZIP</h3><p>In {shell}, run the command for your ZIP in the downloads folder. Compare the entire hash with the matching line in <a href="{release}">SHA256SUMS.txt</a>. If they differ, discard that copy.</p>{hashes}
<h3>Start the dashboard</h3><p>From the extracted folder, run the launcher. Leave the terminal open while you work.</p>{cmd(start)}
<h3>Check the service</h3><p>Open <code>http://127.0.0.1:3001</code> in a browser. In a second terminal, this command should return <code>ok</code> set to true and version <code>0.9.2</code>.</p>{cmd(health)}
<h3>Optional browser rendering and PDF export</h3><p>Run this once from the extracted folder as the same user who runs the dashboard. It downloads Chromium.</p>{cmd(node+' node_modules/playwright/cli.js install chromium')}</section>'''
    return f'''<p><a class="button" href="/download/">Choose a ZIP ↓</a></p><div id="systems" class="tabs"></div>{sections}
<h2 id="standard">Standard ZIP with system Node.js</h2><p>Use Node.js 22.13 or later with npm. Verify the Standard ZIP against the published checksum using the same command above with the filename <code>Call-a-Crawl-0.9.2-Standard.zip</code>. Extract it and run these commands in the folder containing package.json.</p>{cmd("node --version")}{cmd("npm ci --omit=dev")}{cmd("node dist/cli.js serve")}
<p>For PDF and rendered pages, run <code>node node_modules/playwright/cli.js install chromium</code>.</p>
<h2>Your first crawl</h2><p>In Overview, enter a site you manage. Open Crawl Configuration, set the page limit to 5 and concurrency to 1, and keep robots.txt enabled. Start the crawl and open Crawl workspace to review URLs, findings and logs.</p>
<h2>Stop or upgrade</h2><p>Press Ctrl+C in the terminal to stop the service. Back up the entire <code>data</code> folder while the app is stopped. Extract upgrades to a new folder and keep the original backup until you verify your crawl history. If you set WEBCRAWLER_DB, back up that location instead.</p><a href="/troubleshooting/">Troubleshoot startup, rendering and scan errors →</a>'''

def troubleshooting():
    issues=[
     ('Dashboard won’t open or the terminal closes','Start from a terminal so the error stays visible. Make sure you extracted the whole ZIP. Open http://127.0.0.1:3001/api/health on the same computer. If it responds, open the dashboard on that port. If it fails, check the startup message and the port below.'),
     ('Port 3001 is busy (EADDRINUSE)','An instance may already be running. Check the health URL first. For a different port, stop your own instance before reopening its database. On Windows run <code>.\\start.cmd --port 3010</code>. On Linux or macOS run <code>sh start.sh --port 3010</code>. Open <code>http://127.0.0.1:3010</code>.'),
     ('Node not found or module missing','Standalone users should confirm that bin and node_modules were extracted together. Standard users should run <code>node --version</code> and <code>npm ci --omit=dev</code> in the directory containing package-lock.json. Node.js 22.13 or later is required.'),
     ('Permission denied or Exec format error','Check your CPU architecture using <code>uname -m</code>. On Linux or macOS, after verifying the ZIP, restore the runtime permission with <code>chmod +x bin/node</code>. Use a folder that permits execution. Respect operating system and workplace security policies.'),
     ('SQLite is busy or cannot open the database','Close other copies of the app using that database. Confirm you can write to the data directory and check the WEBCRAWLER_DB path. Keep the database and its WAL and SHM files together. Do not delete them to clear a lock.'),
     ('PDF export fails or Chromium is missing','Follow the <a href="/get-started/">Chromium installation steps</a> for your edition. Run the command as the dashboard user. If Linux reports missing libraries, ask your administrator to install the required Playwright system dependencies.'),
     ('Page content is empty or links are missing','Compare the source HTML with the rendered page. Online checks read source HTML. For a JavaScript site you manage, install Chromium in the desktop app and use Page Extractor. Check the network log for the HTTP response.'),
     ('403, 429, CAPTCHA or robots.txt restriction','Stop when the destination refuses access. Check the site policy and ask the site owner for authorization. For 429 responses, wait for the advertised retry time. Do not attempt to bypass verification.'),
     ('Online scan rejects a URL or stops at a redirect','Enter the final public HTTPS URL without a query, fragment, credentials or encoded path. Online scans stay on one origin and refuse redirects. Keep the tab open. If a page cannot be fetched, paste its HTML into the local checker.'),
     ('Daily quota reached or verification timed out','Five verified scan starts are shared worldwide and reset at 00:00 UTC (05:30 IST). See <a href="/status/">current availability</a>. For a timeout, refresh and complete verification. Pasted HTML analysis uses no online starts.')]
    return '''<label for="filter">Find an error or symptom</label><input type="search" id="filter" placeholder="Try 3001, SQLite, Chromium or 403"><p id="matches" role="status"></p><div class="issues">'''+''.join(f'<details><summary>{q}</summary><p>{a}</p></details>' for q,a in issues)+'''</div><h2>Still stuck?</h2><p>Email <a href="mailto:info@webline.cloud">info@webline.cloud</a> with your OS, CPU architecture, edition, version and the exact error. Remove private URLs and personal data. Never send credentials, cookies or database files.</p>'''

catalog = [
 ('crawl','Set up and run a crawl',[
  ('Crawl presets','Start with Quick Scan (50 pages), Standard Audit (500) or Deep Crawl (2,000). Set your own page and depth limits for a specific section.'),
  ('Discovery and scope','Map domain URLs, discover sitemap entries or paste seed URLs. Stay on one host, follow the apex and www pair or include authorized subdomains.'),
  ('Request controls','Set concurrency, delay, random timing variation and retries. Check the robots.txt setting before starting.'),
  features[2],
  ('Live progress','Track pages evaluated, speed, elapsed time and estimated time remaining. Stop and resume a crawl or open its workspace in a separate window.')]),
 ('audit','Investigate SEO findings',[
  features[0],
  ('Health score and severity','Review critical, high, medium and low findings across security, crawlability, indexability, content and links.'),
  ('Results Explorer','Filter by URL, HTTP status, crawl depth, fetch method or outcome. Inspect titles, word counts, incoming and outgoing links, redirects, fallback details and latency.'),
  ('Audit comparison','Choose an earlier crawl to see the change in health score and separate new findings from resolved and persistent ones.')]),
 ('links','Explore site structure',[
  features[1],
  ('Graph views','Switch between links, directory tree, PageRank and anomaly views. Limit the number of nodes, adjust visible edges, zoom, pan and select a page to inspect it.'),
  ('Structural reports','Browse the hierarchy, review potential orphan pages and locate clusters of broken links.'),
  ('Historical graph comparison','See added and removed pages and links. Compare incoming link counts and shifts in internal PageRank across two crawls.')]),
 ('inspect','Inspect assets and requests',[
  ('Images and alt text','Filter for missing alt attributes. Check the source page, image URL, dimensions and loading details before changing a template.'),
  ('Assets and forms','Inventory scripts, stylesheets, documents, PDFs and interactive forms. Separate internal resources from external ones.'),
  ('Activity and network logs','Review crawler events and inspect individual HTTP requests. Filter by resource type or status to investigate failed requests, challenges, transfer sizes and latency.')]),
 ('extract','Extract content and data',[
  features[3],
  ('Page Extractor','Keep the main content or the whole page. Compare raw and cleaned HTML, copy Markdown and inspect metadata, Schema.org data, links and word counts.'),
  ('Dynamic content','Force Chromium for a single page and wait for a CSS selector with a custom timeout. Enable extraction quality metrics in crawl options.'),
  ('Local API','Use POST /api/scrape for page extraction and POST /api/map for URL discovery. Manage crawl sessions and retrieve results through the local API.')]),
 ('export','Share reports and reuse data',[
  ('Web and PDF reports','Open a standalone HTML report or generate a PDF with the health score and issue breakdown. PDF generation requires Chromium.'),
  ('CSV, Excel and JSON','Export page metadata, audit issues and assets. Use the four-sheet Excel workbook for audit, page, asset and link data, or save a complete JSON snapshot.'),
  ('Graph exports','Open GraphML or GEXF in graph analysis tools, or use Cytoscape JSON for interactive visualizations.'),
  ('Network exports','Save request logs as HAR 1.2, JSON or CSV for further investigation.'),
  ('Markdown and archives','Export a Markdown corpus with YAML front matter. Save and reopen a portable .wcrawl archive with crawl data, assets and logs.')]),
 ('workspace','Manage and automate the workspace',[
  features[4],
  ('Workspace views','Switch between cards and a table, rename crawl sessions, reopen reports, delete old runs and change the interface theme.'),
  ('Webhooks','Send a completion notification to a webhook URL. Configure and test webhook delivery in Settings.'),
  ('SQLite tools','Browse tables, run read-only SQL, create and restore snapshots, import or export the database, clear finished crawls and reclaim unused space.'),
  ('External databases','Test a PostgreSQL, MySQL or MariaDB connection, sync data or export SQL.'),
  ('Host and memory settings','Set the node name, network binding and allowed hosts. Monitor uptime and memory usage and choose a RAM budget.')])
]
def feature_catalog():
    links=''.join(f'<a href="#{key}">{title}</a>' for key,title,_ in catalog)
    return f'<nav class="catalog-nav" aria-label="Desktop feature groups">{links}</nav>'+''.join(
        f'<section class="catalog-group" id="{key}"><h2>{title}</h2><div class="feature-spread"><div>{shot(previews[key])}<a href="/docs/#{key}">Read the guide →</a></div>{feature_list(items)}</div></section>'
        for key,title,items in catalog)
