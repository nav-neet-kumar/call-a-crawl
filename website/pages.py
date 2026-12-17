from pathlib import Path
from html import escape
import json
root=Path('public')
url='https://crawl.webline.cloud'
repo='https://github.com/whoisnavneet/call-a-crawl'
release=repo+'/releases/tag/v0.9.2'
editions=['Windows-x64-Standalone','Linux-x64-Standalone','Linux-arm64-Standalone','macOS-x64-Standalone','macOS-arm64-Standalone','Standard']
links=[]
product='Call-a-Crawl by Webline Cloud'
creator={'@type':'Person','name':'Navneet Kumar','url':'https://whoisnavneet.com/'}
publisher={'@type':'Organization','name':'Webline Cloud','url':'https://webline.cloud/'}
def page(slug,title,desc,content,script='',hero=False):
    path='/'+slug+'/' if slug else '/'
    links.append(path)
    label=title+' | '+product if slug else product+' — '+title
    schema=[publisher,{'@type':'WebSite','name':product,'creator':creator,'publisher':publisher,'url':url+'/'}]
    if slug in ('','download','crawler','tools'):
        schema.append({'@type':'SoftwareApplication' if slug=='download' else 'WebApplication','name':product,'alternateName':'Call-a-Crawl','creator':creator,'publisher':publisher,'applicationCategory':'DeveloperApplication','operatingSystem':'Windows, Linux, macOS' if slug=='download' else 'Web browser','offers':{'@type':'Offer','price':'0','priceCurrency':'USD'},'url':url+path})
    if slug:
        schema.append({'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':1,'name':'Home','item':url+'/'},{'@type':'ListItem','position':2,'name':title,'item':url+path}]})
    nav=''.join(f'<a href="/{s}/"'+(' aria-current="page"' if slug==s else '')+'>'+name+'</a>' for s,name in [('crawler','Crawler'),('tools','Tools'),('docs','Docs'),('download','Download')])
    if not slug:
        question='Does pasted HTML leave my browser?'
        answer='No. Pasted HTML is analyzed locally. URL scans require a separate request to the online service.'
        content+=f'<details><summary>{question}</summary><p>{answer}</p></details>'
        schema.append({'@type':'FAQPage','mainEntity':[{'@type':'Question','name':question,'acceptedAnswer':{'@type':'Answer','text':answer}}]})
    js=f'<script src="/{script}.js?v=092" defer></script>' if script else ''
    markup=f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(label)}</title><meta name="author" content="Navneet Kumar"><meta property="og:site_name" content="{product}"><meta name="description" content="{escape(desc)}">
<link rel="canonical" href="{url+path}"><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/style.css?v=092">
<meta property="og:title" content="{escape(label)}"><meta property="og:type" content="website"><meta property="og:url" content="{url+path}"><meta property="og:description" content="{escape(desc)}">
<meta name="twitter:card" content="summary"><meta name="twitter:title" content="{escape(label)}"><meta name="twitter:description" content="{escape(desc)}">
<script type="application/ld+json">{json.dumps({'@context':'https://schema.org','@graph':schema})}</script>
<script src="/config.js?v=092" defer></script><script src="/common.js?v=092" defer></script>{js}</head>
<body><header><a class="brand" href="/"><b>◈</b> Call-a-Crawl <small>by Webline Cloud</small></a><nav>{nav}</nav><button id="theme" aria-label="Toggle light or dark mode">Theme</button></header>
<main><article class="{'hero' if hero else 'content'}"><h1>{escape(title)}</h1><p>{escape(desc)}</p>{content}</article></main>
<footer><div class="credits"><a href="https://webline.cloud/">{product}</a><span>Created by <a href="https://whoisnavneet.com/">Navneet Kumar (whoisnavneet.com)</a></span></div><a href="/about/">About</a><a href="/get-started/">Get started</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a><a href="/changelog/">Changelog</a><a href="/status/">Status</a><a href="mailto:info@webline.cloud">Contact</a></footer></body></html>'''
    dest=root/slug/'index.html'
    if slug=='404':
        dest=root/'404.html'
        links.pop()
        markup=markup.replace(f'<link rel="canonical" href="{url+path}">','<meta name="robots" content="noindex">')
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(markup)
scan='''<form id="scan" class="panel"><label for="url">Website URL</label><input id="url" type="url" placeholder="https://example.com" autocomplete="url">
<div class="row"><button class="primary" value="seo">Analyze SEO</button><button value="crawl">Crawl Website</button></div>
<details><summary>Paste HTML for local analysis</summary><label for="html">Page source (up to 1 MiB)</label><textarea id="html" rows="6" placeholder="Paste HTML here, then choose Analyze SEO"></textarea></details>
<div id="verify"></div><div id="notice" role="status"></div><small id="status">Checking live scan availability…</small></form>
<div id="report"></div><div class="grid"><a class="tile" href="/tools/"><h2>Browser tools ↗</h2><p>Check metadata, robots.txt, sitemaps, headers and redirects locally.</p></a><a class="tile" href="/download/"><h2>Desktop crawler ↓</h2><p>Explore internal links, schedule audits and export reports on your computer.</p></a></div>'''
page('','Free SEO Checker & Website Crawler','Check a page or explore a website. Free to use, no signup or credit card required.',scan,'seo',True)
page('crawler','Website Crawler','Inspect up to 50 pages on one HTTPS origin. Five scan starts are shared worldwide each UTC day.',scan.replace('<button class="primary" value="seo">Analyze SEO</button><button value="crawl">Crawl Website</button>','<button class="primary" value="crawl">Crawl Website</button><button value="seo">Analyze SEO</button>'),'seo',True)
page('tools','Browser tools','Paste source data into one of five local checks. Your input stays in this tab.','''<div id="tabs" class="tabs"></div><div class="panel"><h2 id="tooltitle"></h2><p id="hint"></p><label for="source">Source input</label><textarea id="source" rows="9"></textarea><button id="run" class="primary">Analyze</button> <button id="clear">Clear</button><pre id="result" role="status" hidden></pre></div>''','app')
page('download','Download Call-a-Crawl','Version 0.9.2 for Windows, Linux and macOS. Standalone includes Node.js. Standard requires Node.js 22.13 or later.',f'''<form id="download" class="panel"><label for="edition">Platform and edition</label><select id="edition">{''.join('<option value="'+e+'">'+e.replace('-Standalone',' · Standalone')+'</option>' for e in editions)}</select>
<label for="email">Email (optional)</label><input id="email" type="email" maxlength="254" autocomplete="email">
<label><input type="checkbox" id="consent"> I agree to store my email and registration date for download interest. <a href="/privacy/">Privacy</a></label><div id="verify"></div><p id="notice" role="status"></p><button class="primary">Download ZIP ↓</button></form>
<p>Prefer a direct link? <a href="{release}">All ZIPs and SHA-256 checksums on GitHub</a></p><a href="/get-started/">Installation instructions →</a>''')
page('get-started','Get started','Extract the ZIP into a writable folder. Keep the service on your computer.','''<h2>1. Check the download</h2><p>Compare the SHA256SUMS.txt entry with <code>Get-FileHash filename.zip</code> on Windows, <code>sha256sum filename.zip</code> on Linux or <code>shasum -a 256 filename.zip</code> on macOS.</p>
<h2>2. Launch</h2><p>Standard users first install Node.js 22.13+ and run <code>npm ci --omit=dev</code>. In either edition, run <code>start.cmd</code> on Windows or <code>sh start.sh</code> on Linux or macOS. Open <code>http://127.0.0.1:3001</code>.</p>
<h2>3. Optional Chromium</h2><p>For PDF and rendered pages run <code>node node_modules/playwright/cli.js install chromium</code>. Standalone users should replace node with <code>./bin/node</code> or <code>bin\\node.exe</code>. Linux may need additional system libraries.</p>''')
page('docs','Documentation','Choose a local HTML report, a limited online scan or a full desktop audit.','''<h2>SEO analysis</h2><p>Paste page source for a local check. Add the page URL to classify links. Each applicable check has equal weight. Scores describe the supplied markup and do not predict rankings. Browser reports can be printed, saved as PDF or copied.</p>
<h2>Online scan limits</h2><p>Check <a href="/status/">service status</a> first. Each verified start counts once, including blocked attempts. The shared limit resets at midnight UTC. Keep this tab open. Scans stop at 50 pages, depth three or midnight UTC. Each page requires a fresh robots check. Rules are interpreted conservatively. Redirects, query strings, encoded paths and non-HTTPS addresses are refused. Requests time out after 10 seconds and HTML is limited to 1 MiB per page.</p>
<h2>Desktop workflow</h2><p>Set a start URL and limits in Overview. Open Advanced Crawl Settings for CSS fields. Explore the internal link graph and combined network and activity logs in Crawl workspace. Use Advanced Tools for Page Extractor. Export CSV, XLSX, JSON or PDF from saved crawls. Keep local databases and reports private.</p><a href="/get-started/">Install the application →</a>''')
page('privacy','Privacy and data rights','Browser tools and pasted HTML checks process your input locally.','''<h2>Online scans</h2><p>Cloudflare processes network requests and Turnstile verification. The scan service sends the hostname to Cloudflare DNS and requests robots.txt and pages from the website. D1 stores daily counts of starts and page outcomes, short-lived hashed request identifiers and one-use scan hashes. Expired hashes are cleaned on subsequent requests. The browser carries the URL queue. The application does not save target HTML to D1. Avoid entering confidential URLs.</p><h2>Downloads and storage</h2><p>We count verified download clicks by day and edition. If you opt in, we keep your email and registration date until deletion. Direct GitHub downloads are available without email. GitHub and Cloudflare process requests under their own policies. Cloudflare Web Analytics measures aggregate site traffic and page performance. A theme preference is saved locally.</p><h2>Access, correction and deletion</h2><p>Contact <a href="mailto:info@webline.cloud">info@webline.cloud</a> from the registered email. Never include passwords. Desktop data stays on your machine unless you configure external services or share reports.</p>''')
page('terms','Terms of use','Only inspect websites you are authorized to access.','''<p>Respect robots.txt, website terms, access controls and shared limits. Do not submit secrets, probe private networks or attempt to bypass restrictions. Results are informational and may be incomplete.</p><h2>Desktop license</h2><p>Free personal and commercial use. Copyright © 2026 Navneet Kumar. Redistribution of the author’s code requires written permission. Third-party licenses apply separately. See LICENSE.txt in the ZIP.</p>''')
page('about','About Call-a-Crawl','Navneet Kumar created Call-a-Crawl by Webline Cloud for site owners, developers and SEO teams.','<p>Inspect a page in your browser or keep detailed crawl history locally with the desktop application.</p><a href="'+repo+'">Project on GitHub</a>')
page('changelog','Changelog','Release history and changes to the online service.','<h2>0.9.2</h2><p>Call-a-Crawl by Webline Cloud now credits Navneet Kumar on the website, desktop dashboard, terminal and reports. Updated the bundled Linux service path.</p><h2>0.9.1</h2><p>Removed saved login sessions, grouped advanced extraction settings, combined crawl logs and added native Excel workbooks.</p><a href="'+release+'">Release notes and files</a>')
page('status','Service status','This page checks the API and database on load.','<div class="panel" id="status" role="status">Checking…</div><p>The shared daily limit resets at 00:00 UTC. <a href="/tools/">Browser tools</a> work independently of scan availability.</p>')
page('404','Page not found','This address does not point to a Call-a-Crawl page.','<a href="/">Return to the SEO checker →</a>')
(root/'sitemap.xml').write_text('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+''.join('<url><loc>'+url+p+'</loc></url>' for p in links)+'</urlset>')
