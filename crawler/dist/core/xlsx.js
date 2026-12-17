// Package existing SpreadsheetML reports as Office Open XML workbooks.
import {load} from 'cheerio';
import {crc32, deflateRawSync} from 'node:zlib';

function zip(files) {
    const parts=[], index=[];
    let offset=0;
    for (const [name,xml] of Object.entries(files)) {
        const data=Buffer.from(xml), packed=deflateRawSync(data), path=Buffer.from(name);
        const head=Buffer.alloc(30);
        head.writeUInt32LE(0x04034b50);
        head.writeUInt16LE(20,4);
        head.writeUInt16LE(8,8);
        head.writeUInt16LE(33,12);
        head.writeUInt32LE(crc32(data),14);
        head.writeUInt32LE(packed.length,18);
        head.writeUInt32LE(data.length,22);
        head.writeUInt16LE(path.length,26);
        const entry=Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50);
        entry.writeUInt16LE(20,4);
        head.copy(entry,6,4);
        entry.writeUInt32LE(offset,42);
        parts.push(head,path,packed);
        index.push(entry,path);
        offset+=30+path.length+packed.length;
    }
    const end=Buffer.alloc(22), directory=Buffer.concat(index);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(index.length/2,8);
    end.writeUInt16LE(index.length/2,10);
    end.writeUInt32LE(directory.length,12);
    end.writeUInt32LE(offset,16);
    return Buffer.concat([...parts,directory,end]);
}
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function workbook(xml) {
    const $=load(xml.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,''),{xml:true});
    const base='http://schemas.openxmlformats.org/', ns=base+'spreadsheetml/2006/main';
    const rel=base+'officeDocument/2006/relationships';
    const links=s=>'<Relationships xmlns="'+base+'package/2006/relationships">'+s+'</Relationships>';
    const link=(id,type,target)=>'<Relationship Id="r'+id+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>';
    const override=(part,type)=>'<Override PartName="/xl/'+part+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+type+'+xml"/>';
    const files={'_rels/.rels':links(link(1,'officeDocument','xl/workbook.xml')+
        '<Relationship Id="r2" Type="'+base+'package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>')};
    files['docProps/core.xml']='<cp:coreProperties xmlns:cp="'+base+'package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Call-a-Crawl by Webline Cloud</dc:title><dc:creator>Navneet Kumar (https://whoisnavneet.com)</dc:creator></cp:coreProperties>';
    let sheets='',rels='',types=override('workbook.xml','sheet.main');
    $('Worksheet').each((i,sheet)=>{
        const id=i+1, file='worksheets/sheet'+id+'.xml';
        sheets+='<sheet name="'+esc($(sheet).attr('ss:Name')||'Sheet'+id)+'" sheetId="'+id+'" r:id="r'+id+'"/>';
        rels+=link(id,'worksheet',file);
        types+=override(file,'worksheet');
        const rows=$(sheet).find('Row').toArray().map(row=>{
            const cells=$(row).children('Cell').toArray().map(cell=>{
                const data=$(cell).find('Data'), v=data.text();
                if(data.attr('ss:Type')==='Number' && v.trim() && Number.isFinite(Number(v)))return '<c><v>'+Number(v)+'</v></c>';
                return '<c t="inlineStr"><is><t xml:space="preserve">'+esc(v.slice(0,32767))+'</t></is></c>';
            });
            return '<row>'+cells.join('')+'</row>';
        });
        files['xl/'+file]='<worksheet xmlns="'+ns+'"><sheetData>'+rows.join('')+'</sheetData></worksheet>';
    });
    files['xl/workbook.xml']='<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+sheets+'</sheets></workbook>';
    files['xl/_rels/workbook.xml.rels']=links(rels);
    files['[Content_Types].xml']='<Types xmlns="'+base+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'+types+'</Types>' ;
    return zip(files);
}
