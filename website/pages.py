from comparison import comparison
from site_content import HOME_INTRO, FEATURE_SECTION, API_GUIDE, DOC_LINKS, CASE_TITLE, CASE_DESC, CASE_BODY, FAQ_TITLE, FAQ_DESC, FAQ_BODY, FAQ
from guide import guide, note, screens, previews
from sections import site_map, feature_list, features, compare, installation, troubleshooting, catalog, feature_catalog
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
    if slug != '404':
        schema.append({'@type':'WebPage','name':label,'url':url+path,'description':desc,'isPartOf':{'@type':'WebSite','url':url+'/'},'author':creator})
    if slug in ('','download','crawler','tools','features'):
        schema.append({'@type':'SoftwareApplication' if slug in ('download','features') else 'WebApplication','name':product,'alternateName':'Call-a-Crawl','creator':creator,'publisher':publisher,'applicationCategory':'DeveloperApplication','operatingSystem':'Windows, Linux, macOS' if slug in ('download','features') else 'Web browser','offers':{'@type':'Offer','price':'0','priceCurrency':'USD'},'url':url+path})
    if slug in ('download','features'):
        schema[-1].update(softwareVersion='0.9.2',downloadUrl=url+'/download/',featureList=[name for _,_,items in catalog for name,_ in items])
    if slug == 'features':
        schema[-1]['screenshot']=[url+'/screens/'+key+'.webp' for key in previews.values()]
    if slug == 'compare':
        schema[-1].update(dateModified='2026-12-18',publisher=publisher,author=publisher,
                          about=[{'@type':'SoftwareApplication','name':name} for name in [product,'Screaming Frog SEO Spider','Firecrawl']])
    if slug == 'docs':
        schema.append({'@type':'TechArticle','headline':title,'description':desc,'url':url+path,
                       'image':[url+'/screens/'+key+'.webp' for key in screens], 'publisher':publisher,'author':creator})
    if slug == 'case-study':
        schema.append({'@type':'Article','headline':title,'description':desc,'url':url+path,'datePublished':'2026-12-18','publisher':publisher,'author':creator,'image':[url+'/screens/workspace.webp',url+'/screens/audit.webp']})
    if slug == 'faq':
        schema.append({'@type':'FAQPage','mainEntity':[{'@type':'Question','name':q,'acceptedAnswer':{'@type':'Answer','text':a}} for q,a in FAQ]})
    if slug and slug!='404':
        schema.append({'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':1,'name':'Home','item':url+'/'},{'@type':'ListItem','position':2,'name':title,'item':url+path}]})
    nav=''.join(f'<a href="/{s}/"'+(' aria-current="page"' if slug==s else '')+'>'+name+'</a>' for s,name in [('crawler','Crawler'),('tools','Tools'),('features','Features'),('docs','Docs'),('download','Download ↓')])
    if not slug:
        question='Does pasted HTML leave my browser?'
        answer='No. Pasted HTML is analyzed locally. URL scans require a separate request to the online service.'
        content+=f'<details><summary>{question}</summary><p>{answer}</p></details>'
        schema.append({'@type':'FAQPage','mainEntity':[{'@type':'Question','name':question,'acceptedAnswer':{'@type':'Answer','text':answer}}]})
    js=f'<script src="/{script}.js?v=106" defer></script>' if script else ''
    intro=f'<h1>{escape(title)}</h1><p class="lead">{escape(desc)}</p>'
    if hero:
        form,rest=content.split('</form>',1)
        content=f'<div class="opening"><div>{intro}{HOME_INTRO if not slug else ''}{form}</form></div>{site_map()}</div>'+rest
    else:
        trail=f'<a href="/">Home</a> / {escape(title)}' if slug!='404' else ''
        content=f'<div class="trail">{trail}</div>'+intro+content
    layout='comparison-page' if slug=='compare' else 'illustrated' if slug in ('docs','features') else ''
    markup=f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(label)}</title><meta name="author" content="Navneet Kumar"><meta property="og:site_name" content="{product}"><meta name="description" content="{escape(desc)}">
<link rel="canonical" href="{url+path}"><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/style.css?v=106">
<meta property="og:title" content="{escape(label)}"><meta property="og:type" content="website"><meta property="og:url" content="{url+path}"><meta property="og:description" content="{escape(desc)}">
<meta name="twitter:card" content="summary"><meta name="twitter:title" content="{escape(label)}"><meta name="twitter:description" content="{escape(desc)}">
<script type="application/ld+json">{json.dumps({'@context':'https://schema.org','@graph':schema})}</script>
<script src="/config.js?v=106" defer></script><script src="/common.js?v=106" defer></script>{js}</head>
<body><header><a class="brand" href="/"><b aria-hidden="true">◈</b><span>Call-a-Crawl</span><small>by Webline Cloud</small></a><nav>{nav}</nav><button id="theme" aria-label="Toggle light or dark mode">Theme</button></header>
<main><article class="{'hero' if hero else 'content'}{(' '+layout) if layout else ''}">{content}</article></main>
<footer><a class="footer-brand" href="https://webline.cloud/">Call-a-Crawl <small>by Webline Cloud</small></a><a href="/about/">About</a><a href="/compare/">Compare crawlers</a><a href="/get-started/">Get started</a><a href="/troubleshooting/">Troubleshooting</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a><a href="/changelog/">Changelog</a><a href="/status/">Status</a><a href="mailto:info@webline.cloud">Contact</a></footer></body></html>'''
    dest=root/slug/'index.html'
    if slug=='404':
        dest=root/'404.html'
        links.pop()
        markup=markup.replace(f'<link rel="canonical" href="{url+path}">','<meta name="robots" content="noindex">')
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(markup)
scan='''<form id="scan" class="panel"><label for="url">Website URL</label><input id="url" type="text" inputmode="url" placeholder="Enter a website or choose a saved example" autocomplete="url">
<div class="row"><button class="primary" value="seo">Analyze SEO</button><button value="crawl">Crawl Website</button></div>
<p class="scan-limits">SEO checks 1 page. Crawls cover up to 25 pages. Both share 5 live scans per day.</p>
<details class="examples"><summary>Check saved scans without using a daily scan</summary><small>Previously generated scans</small>
<div><button type="button" data-host="isitfree.webline.cloud">isitfree.webline.cloud</button><button type="button" data-host="webline.cloud">webline.cloud</button><button type="button" data-host="whoisnavneet.com">whoisnavneet.com</button><button type="button" data-host="example.com">example.com</button></div></details>
<details><summary>Paste HTML for local analysis</summary><label for="html">Page source (up to 1 MiB)</label><textarea id="html" rows="6" placeholder="Paste HTML here, then choose Analyze SEO"></textarea></details>
<div id="verify"></div><div id="notice" role="status"></div><small id="status">Checking live scan availability…</small>
<div id="quota-download" hidden><p>All five live scans have been used today. Continue on your computer with no daily scan limit, or open a saved report.</p><a class="button" href="/download/">Download the free desktop app</a></div></form>
<div id="report"></div>'''
desktop='''<section id="desktop-next" class="desktop"><div><h2>Need more than 25 pages?</h2><p>Choose a 500-page or 2,000-page desktop crawl, or set your own limit. Save reports and compare fixes without a daily quota.</p><a class="button" href="/download/">Download the free desktop app</a><br><br><a href="/features/">Explore all features →</a></div>'''+feature_list([features[i] for i in [0,1,3,6]])+'''</section>
<div class="strip"><div><strong>Call-a-Crawl for desktop</strong><p>Free for personal and commercial use. Windows, Linux and macOS.</p></div><a class="button" href="/download/">Download v0.9.2 ↓</a></div>
<p class="compare-entry"><a href="/compare/">Call-a-Crawl vs Screaming Frog vs Firecrawl →</a> Compare free limits, pricing and desktop features.</p>
<h2>Before you scan</h2><details><summary>How many pages can I check?</summary><p>Analyze SEO checks one page. Crawl Website follows links on the same HTTPS origin up to 25 pages. A live scan uses one of five shared starts per day. Saved reports and pasted HTML are free of quota limits.</p></details>
<details><summary>Can I check a site that uses JavaScript?</summary><p>The online checker reads the original HTML. Use the <a href="/get-started/">desktop app with Chromium</a> for rendered pages.</p></details>'''
page('','Free SEO Checker & Website Crawler','Check titles, headings, links and indexing rules on one page, or follow internal links across up to 25 pages.',scan+desktop,'seo',True)
page('crawler','Website Crawler','Crawl up to 25 pages on one HTTPS site. Review page titles, HTTP responses and technical SEO findings.',scan.replace('<button class="primary" value="seo">Analyze SEO</button><button value="crawl">Crawl Website</button>','<button class="primary" value="crawl">Crawl Website</button><button value="seo">Analyze SEO</button>')+compare()+'<p><a href="/compare/">Compare desktop crawlers</a> or read the <a href="/docs/">crawl rules</a> or <a href="/troubleshooting/">diagnose a stopped scan</a>.</p>','seo',True)
page('compare','Call-a-Crawl vs Screaming Frog vs Firecrawl','Compare free crawl limits, pricing, SEO audits and data extraction. See how Call-a-Crawl performed in a 500-page local test.',comparison(),'compare')
page('features','Desktop crawler features','Find duplicate pages, trace internal links and extract content with the free desktop crawler for Windows, Linux and macOS.','<div class="row"><a class="button" href="/download/">Download free</a><a href="/docs/#crawl">Follow the desktop guide →</a><a href="/compare/">Compare with Screaming Frog and Firecrawl →</a></div>'+note+feature_catalog()+compare()+FEATURE_SECTION+'<div class="row"><a class="button" href="/download/">Download the app ↓</a><a href="/get-started/">Installation guide →</a></div>')
page('troubleshooting','Troubleshooting','Resolve startup errors, SQLite locks, missing Chromium, blocked URLs and online scan limits.',troubleshooting())
page('tools','SEO browser tools','Check meta tags, robots.txt, XML sitemaps, HTTP headers and redirect chains locally in your browser.','''<div id="tabs" class="tabs"></div><div class="panel"><h2 id="tooltitle"></h2><p id="hint"></p><label for="source">Source input</label><textarea id="source" rows="9"></textarea><button id="run" class="primary">Analyze</button> <button id="clear">Clear</button><pre id="result" role="status" hidden></pre></div>''','app')
page('download','Download Call-a-Crawl','Version 0.9.2 for Windows, Linux and macOS. Standalone includes Node.js. Standard requires Node.js 22.13 or later.',f'''<form id="download" class="panel"><label for="edition">Platform and edition</label><select id="edition">{''.join('<option value="'+e+'">'+e.replace('-Standalone',' · Standalone')+'</option>' for e in editions)}</select>
<label for="email">Email (optional)</label><input id="email" type="email" maxlength="254" autocomplete="email">
<label><input type="checkbox" id="consent"> I agree to store my email and registration date for download interest. <a href="/troubleshooting/">Troubleshooting</a><a href="/privacy/">Privacy</a></label><div id="verify"></div><p id="notice" role="status"></p><button class="primary">Download ZIP ↓</button></form>
<p>Prefer a direct link? <a href="{release}">All ZIPs and SHA-256 checksums on GitHub</a></p><div class="resource-links"><a href="/compare/">Compare crawlers</a><a href="/get-started/">Installation guide →</a><a href="/troubleshooting/">Troubleshooting</a><a href="/features/">Desktop features</a></div>''')
page('get-started','Install Call-a-Crawl','Choose your operating system for standalone installation, or skip to the Standard ZIP instructions if you already use Node.js.', '<a href="#standard">Standard ZIP instructions ↓</a>'+installation(release))
online_guide='''<p>Choose <a href="/">Analyze SEO</a> to check one page or <a href="/crawler/">Crawl Website</a> to follow links on one HTTPS origin. For a local check, paste HTML and include the page URL to classify links.</p>
<p>Start with <b>SEO findings</b> for one page or <b>What to fix first</b> for a crawl. The <a href="/download/">desktop app</a> includes fix recommendations in its technical audit. Open Issues to see every finding, then Page details to inspect the underlying markup data. In a crawl, Pages also shows skipped URLs and reasons.</p>
<details><summary>How scores work</summary><p>Each applicable check has equal weight. Ratings range from Poor (below 50) to Needs work (50–74), Good (75–89) and Excellent (90–100). A crawl averages scored pages and excludes skipped URLs. Duplicate titles and descriptions appear in Issues without changing the score. Scores describe the supplied markup and do not predict rankings. Copy the report or print it to PDF before closing the tab.</p></details>
<details><summary>Online scan limits and saved examples</summary><p>Check <a href="/status/">service status</a> first. Saved reports for isitfree.webline.cloud, webline.cloud, whoisnavneet.com and example.com cost zero starts. Select a saved report, or enter one of these exact hosts. Other verified live starts count once, including blocked attempts. The shared limit resets at midnight UTC. Keep this tab open. Scans stop at 25 pages, depth three or midnight UTC. Each page requires a fresh robots check. Rules are interpreted conservatively. Redirects, query strings, encoded paths and non-HTTPS addresses are refused. Requests time out after 10 seconds and HTML is limited to 1 MiB per page.</p></details>'''+note
page('docs','SEO audit and website crawler guide','Learn how to read your online SEO report, run a desktop crawl, investigate broken links and export findings with step-by-step screenshots.',DOC_LINKS+guide(online_guide)+API_GUIDE)
page('case-study',CASE_TITLE,CASE_DESC,CASE_BODY)
page('faq',FAQ_TITLE,FAQ_DESC,FAQ_BODY)
page('privacy','Privacy and data rights','Browser tools and pasted HTML checks process your input locally.','''<h2>Online scans</h2><p>Online scans check the public website you enter. We keep limited service and security records to protect the scanner and manage daily limits, but do not store scanned page HTML in our database. Saved examples are previously generated reports. Avoid entering private or confidential URLs.</p><h2>Downloads and storage</h2><p>We count app download button clicks in aggregate, without tracking cookies. Verified ZIP requests are counted separately. Email is optional and saved only with your consent. GitHub and Cloudflare handle their own service data. Cloudflare Web Analytics measures aggregate traffic without tracking cookies.</p><h2>Cookies and preferences</h2><p>Essential security and consent storage keep the site working. You can accept or reject optional preference storage (such as saving your theme) and change your choice using Cookie settings in the footer. Rejecting optional storage does not block scans or downloads.</p><h2>Access, correction and deletion</h2><p>Contact <a href="mailto:info@webline.cloud">info@webline.cloud</a> from the registered email. Never include passwords. Desktop data stays on your machine unless you configure external services or share reports.</p>''')
page('terms','Terms of use','Only inspect websites you are authorized to access.','''<p>Respect robots.txt, website terms, access controls and shared limits. Do not submit secrets, probe private networks or attempt to bypass restrictions. Results are informational and may be incomplete.</p><h2>Desktop license</h2><p>Free personal and commercial use. Redistribution of the author’s code requires written permission. Third-party licenses apply separately. See LICENSE.txt in the ZIP for copyright and license details.</p>''')
page('about','About Call-a-Crawl','Call-a-Crawl helps site owners, developers and SEO teams inspect websites.','<p>Inspect a page in your browser or keep detailed crawl history locally with the desktop application.</p><a href="'+repo+'">Project on GitHub</a>')
page('changelog','Changelog','Release history and changes to the online service.','<h2>0.9.2</h2><p>Updated branding across the desktop dashboard, terminal and reports. Updated the bundled Linux service path.</p><h2>0.9.1</h2><p>Removed saved login sessions, grouped advanced extraction settings, combined crawl logs and added native Excel workbooks.</p><a href="'+release+'">Release notes and files</a>')
page('status','Service status','Check online scan availability and the remaining shared quota.','<div class="panel" id="status" role="status">Checking…</div><p>The shared daily limit resets at 00:00 UTC. <a href="/tools/">Browser tools</a> work independently of scan availability.</p>')
page('404','Page not found','This address does not point to a Call-a-Crawl page.','<section class="not-found panel"><div class="error-number" aria-hidden="true">404</div><h2>This link has reached a dead end.</h2><p>The page may have moved or the address may be incorrect. Continue exploring Call-a-Crawl.</p><div class="row"><a class="button" href="/">Back to homepage</a><a href="/download/">Download desktop app ↓</a></div><div class="resource-links"><a href="/crawler/">Website crawler</a><a href="/features/">Features</a><a href="/docs/">Documentation</a><a href="/faq/">FAQ</a></div></section>')
(root/'sitemap.xml').write_text('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+''.join('<url><loc>'+url+p+'</loc></url>' for p in links)+'</urlset>')
