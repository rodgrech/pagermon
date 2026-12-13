#!/usr/bin/env python3
"""Check the pilot account's bridge link without displaying its PIN or email."""
import json
import sqlite3
import urllib.request

base = '/home/rodggrech/pagermon/data/'
with open(base + 'config.json', encoding='utf-8') as file:
    radio = json.load(file)['integrations']['radio']
with sqlite3.connect(base + 'messages.db') as db:
    row = db.execute('SELECT email FROM users WHERE username=? AND status=? AND approvalpending=0',
                     ('rodgrech-adm', 'active')).fetchone()
if not row:
    raise SystemExit('Pilot CWA account is not active')
request = urllib.request.Request(radio['remoteUrl'].rstrip('/') + '/users/pin',
    data=json.dumps({'email': row[0]}).encode(),
    headers={'Authorization': 'Bearer ' + radio['thinLineLinkToken'],
             'Content-Type': 'application/json'}, method='POST')
with urllib.request.urlopen(request, timeout=5) as response:
    payload = json.load(response)
    if response.status != 200 or not payload.get('pin'):
        raise SystemExit('Linked ThinLine account unavailable')
    print('Pilot link OK; PIN length:', len(payload['pin']))
