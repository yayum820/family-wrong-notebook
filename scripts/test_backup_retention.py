"""Verify retention cannot prune recent, unrelated, incomplete or symlinked data."""
import pathlib,tempfile,subprocess,os,time
script=pathlib.Path(__file__).resolve().parents[1]/'deploy/prune-backups.sh'
with tempfile.TemporaryDirectory() as d:
 root=pathlib.Path(d)/'backups';root.mkdir();old=time.time()-40*86400
 for name in ['20260901-031000','20261019-031000','unrelated','20260901-031000.incomplete','20260802-031000']:
  p=root/name;p.mkdir();(p/'sentinel').write_text('test')
  if name=='20260901-031000':(p/'.complete').write_text('family-wrong-notebook-v2')
  if name!='20261019-031000':os.utime(p,(old,old))
 outside=pathlib.Path(d)/'outside';outside.mkdir();(outside/'sentinel').write_text('keep')
 (root/'20260801-031000').symlink_to(outside,target_is_directory=True)
 for name,age in [('20260910-000000',30*86400+120),('20260911-000000',30*86400-120)]:
  boundary=root/name;boundary.mkdir();(boundary/'.complete').write_text('family-wrong-notebook-v2');os.utime(boundary,(time.time()-age,time.time()-age))
 subprocess.run(['sh',str(script),str(root)],check=True)
 assert not (root/'20260910-000000').exists() and (root/'20260911-000000').exists(), 'Thirty-day boundary'
 assert not (root/'20260901-031000').exists()
 for name in ['20261019-031000','unrelated','20260901-031000.incomplete','20260801-031000','20260802-031000']:assert (root/name).exists()
 assert (outside/'sentinel').read_text()=='keep'
 print('PASS: only expired direct timestamp snapshots pruned; recent, unrelated, incomplete, symlink and target retained')

# Exercise failure paths without touching Docker or a real backup destination.
import shutil
with tempfile.TemporaryDirectory() as d:
 root=pathlib.Path(d);bin=root/'bin';bin.mkdir()
 for name in ['backup.sh','prune-backups.sh']:
  shutil.copy(script.parent/name,root/name);(root/name).chmod(0o700)
 (root/'.env').write_text('TEST=only\n')
 (bin/'docker').write_text('''#!/bin/sh
[ "${FAKE_SNAPSHOT_FAIL:-false}" = true ] && exit 9
case "$1" in
 exec) exit 0;;
 cp) case "$2" in */config) mkdir -p "$3"; echo '{}' > "$3/app-config.json";; *) echo test > "$3";; esac;;
 inspect) echo fake-image;;
 run) echo ok;;
esac
''');(bin/'docker').chmod(0o700)
 (bin/'flock').write_text('#!/bin/sh\nexit 0\n');(bin/'flock').chmod(0o700)
 (bin/'rsync').write_text('#!/bin/sh\nexit 7\n');(bin/'rsync').chmod(0o700)
 expired=root/'backups/20200101-000000';expired.mkdir(parents=True);(expired/'.complete').write_text('family-wrong-notebook-v2');os.utime(expired,(old,old))
 env={**os.environ,'PATH':str(bin)+os.pathsep+os.environ['PATH'],'FAKE_SNAPSHOT_FAIL':'true'}
 failed=subprocess.run(['sh',str(root/'backup.sh')],env=env,capture_output=True)
 assert failed.returncode!=0 and expired.exists(), 'Failed snapshot must not prune old backup'
 shutil.rmtree(next((root/'backups').glob('*.incomplete')))
 env['FAKE_SNAPSHOT_FAIL']='false';env['RSYNC_ENABLED']='true';env['RSYNC_DEST']='test@unreachable:/backups/'
 failed=subprocess.run(['sh',str(root/'backup.sh')],env=env,capture_output=True)
 assert failed.returncode!=0 and b'local snapshot retained' in failed.stdout
 complete=[p for p in (root/'backups').iterdir() if (p/'dev.db').exists()]
 assert len(complete)==1 and (complete[0]/'config/app-config.json').exists(), 'Failed sync must retain complete local snapshot'
 print('PASS: failed snapshot performs no pruning; failed offsite transfer retains complete local snapshot')
 # Force a same-second timestamp and ensure the finished backup is never moved.
 name=complete[0].name
 (bin/'date').write_text('#!/bin/sh\nprintf "%s\\n" "'+name+'"\n');(bin/'date').chmod(0o700)
 prior=(complete[0]/'dev.db').read_bytes()
 collision=subprocess.run(['sh',str(root/'backup.sh')],env=env,capture_output=True)
 assert collision.returncode!=0 and b'name collision' in collision.stdout
 assert (root/'backups'/name/'dev.db').read_bytes()==prior
 assert not (root/'backups'/(name+'.incomplete')).exists()
 print('PASS: colliding timestamp aborts without moving or replacing an existing complete snapshot')

 # A previous failed .incomplete directory is equally protected from collisions.
 incomplete=root/'backups/20300101-000000.incomplete';incomplete.mkdir();(incomplete/'sentinel').write_text('keep')
 (bin/'date').write_text('#!/bin/sh\nprintf "%s\n" "20300101-000000"\n')
 collision=subprocess.run(['sh',str(root/'backup.sh')],env=env,capture_output=True)
 assert collision.returncode!=0 and (incomplete/'sentinel').read_text()=='keep'
 print('PASS: existing incomplete directory also survives timestamp collision')
