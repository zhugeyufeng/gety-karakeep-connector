"""Local read-only fixture server. No Karakeep credentials or internet required."""
import json, pathlib, argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs
P=pathlib.Path(__file__).parent
PDF=(P/'fixtures/sample.pdf').read_bytes()
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get('Authorization') != 'Bearer test-key':
            self.send_error(401); return
        u=urlsplit(self.path); path=u.path; q=parse_qs(u.query)
        common=dict(createdAt='2025-01-01T00:00:00Z',modifiedAt=None,tags=[dict(id='t',name='research')],summary='AI summary',note='test note',assets=[])
        records=[dict(common,id='link1',title='Local web fixture',content=dict(type='link',url='https://example.com',htmlContent='<p>Index this Chinese 中文</p>',pdfAssetId='pdf1')),dict(common,id='text1',content=dict(type='text',text='Local text note'))]
        if path=='/api/v1/assets/pdf1':
            self.send_response(200); self.send_header('Content-Type','application/pdf');self.send_header('Content-Length',str(len(PDF)));self.end_headers();self.wfile.write(PDF);return
        if path=='/api/v1/lists': obj={'lists':[{'id':'l','name':'Research list'}]}
        elif path in ['/api/v1/bookmarks','/api/v1/lists/l/bookmarks']:
            if path!='/api/v1/bookmarks': records=records[:1]
            index=int(q.get('cursor',['0'])[0]); size=int(q.get('limit',['1'])[0]);obj={'bookmarks':records[index:index+size],'nextCursor':str(index+size) if index+size<len(records) else None}
        else: self.send_error(404);return
        data=json.dumps(obj).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--port',type=int,default=8765);a=p.parse_args()
    ThreadingHTTPServer(('127.0.0.1',a.port),Handler).serve_forever()
