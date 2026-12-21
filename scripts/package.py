import json, zipfile, pathlib
root=pathlib.Path(__file__).resolve().parent.parent
manifest_bytes = (root / 'manifest.json').read_bytes()
m = json.loads(manifest_bytes)
out = root / 'release'
out.mkdir(exist_ok=True)
(out / 'manifest.json').write_bytes(manifest_bytes)
with zipfile.ZipFile(out/f"{m['id']}-{m['version']}.zip",'w',zipfile.ZIP_DEFLATED) as z:
    for file in ['manifest.json',m['entry'],m['entry']+'.map','THIRD_PARTY_NOTICES.md']:
        z.write(root/file,file)
    for file in (root/'licenses').glob('*'): z.write(file,file.relative_to(root))
print(out)
