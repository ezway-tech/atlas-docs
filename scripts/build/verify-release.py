"""Compare public release metadata and artifact digests with the local tag."""
import hashlib
import json
import re
import subprocess
import sys
import urllib.request


def fetch(url, token=None):
    headers = {'Accept': 'application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json'} if token else {}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=90) as response:
        return response.read()


def check(condition, message):
    if not condition:
        sys.exit(message)


v = sys.argv[1]
check(re.fullmatch(r'\d+\.\d+\.\d+', v), 'Expected X.Y.Z')
tag = 'v' + v
rev = subprocess.check_output(['git', 'rev-parse', tag+'^{commit}'], text=True).strip()
api = 'https://api.github.com/repos/ezway-tech/atlas-docs/'
check(json.loads(fetch(api+'commits/'+tag))['sha'] == rev, 'GitHub tag mismatch')
release = json.loads(fetch(api+'releases/latest'))
check(release['tag_name'] == tag, 'GitHub latest mismatch')
assets = {a['name']: a['browser_download_url'] for a in release['assets']}
name = 'atlas-docs-'+v+'.tgz'
digest = hashlib.sha256(fetch(assets[name])).hexdigest()
check(fetch(assets[name+'.sha256']).decode().split()[0] == digest, 'GitHub checksum mismatch')
npm = json.loads(fetch('https://registry.npmjs.org/atlas-docs/latest'))
check(npm['version'] == v and npm.get('atlasRevision') == rev, 'npm revision mismatch')
check(hashlib.sha256(fetch(npm['dist']['tarball'])).hexdigest() == digest, 'npm tarball mismatch')
repo = 'ezwaytechvn/atlas-docs'
token = json.loads(fetch('https://auth.docker.io/token?service=registry.docker.io&scope=repository:'+repo+':pull'))['token']


def registry(path):
    return fetch('https://registry-1.docker.io/v2/'+repo+'/'+path, token)


manifest = registry('manifests/'+v)
check(registry('manifests/latest') == manifest, 'Docker latest mismatch')
index = json.loads(manifest)
images = [json.loads(registry('manifests/'+entry['digest'])) for entry in index.get('manifests', [])
          if entry['platform']['os'] != 'unknown'] if 'manifests' in index else [index]
check(images, 'Missing Docker image')
for image in images:
    labels = json.loads(registry('blobs/'+image['config']['digest']))['config']['Labels']
    check(labels['org.opencontainers.image.revision'] == rev and labels['org.opencontainers.image.version'] == v, 'Docker revision mismatch')
print('Verified GitHub, npm and Docker Hub', v, rev, digest)
