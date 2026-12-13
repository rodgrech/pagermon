#!/usr/bin/env python3
"""Apply a generated link token to one host without logging the secret."""
import argparse
import json
import os
from pathlib import Path
import re
import sys
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument('--cwa-config')
parser.add_argument('--bridge-env')
args = parser.parse_args()
if bool(args.cwa_config) == bool(args.bridge_env):
    parser.error('specify exactly one target')
token = sys.stdin.read().strip()
if not re.fullmatch(r'[0-9a-f]{64}', token):
    parser.error('expected a 32-byte lowercase hex token on stdin')

target = Path(args.cwa_config or args.bridge_env)
stat = target.stat()
if args.cwa_config:
    data = json.loads(target.read_text())
    radio = data.setdefault('integrations', {}).setdefault('radio', {})
    radio.update({
        'thinLineLoginHelperEnabled': True,
        'thinLinePilotUsername': 'rodgrech-adm',
        'thinLinePublicUrl': 'https://thinline.grech.id.au',
        'thinLineServerId': 1,
        'thinLineLinkToken': token,
    })
    content = json.dumps(data, indent=2, ensure_ascii=False) + '\n'
else:
    lines = [line for line in target.read_text().splitlines()
             if not line.startswith('THINLINE_LINK_TOKEN=')]
    lines.append('THINLINE_LINK_TOKEN=' + token)
    content = '\n'.join(lines) + '\n'

with tempfile.NamedTemporaryFile(mode='w', dir=target.parent, prefix=target.name + '.',
                                 delete=False) as tmp:
    tmp.write(content)
    tmp.flush()
    os.fsync(tmp.fileno())
    temp_path = Path(tmp.name)
os.chmod(temp_path, stat.st_mode & 0o777)
os.chown(temp_path, stat.st_uid, stat.st_gid)
os.replace(temp_path, target)
