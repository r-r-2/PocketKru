import os
import sqlite3, datetime, json
db=sqlite3.connect(':memory:'); db.execute('PRAGMA foreign_keys=ON')
import glob
for f in sorted(glob.glob(os.path.join(os.path.dirname(__file__), '..', '..', 'migrations', '*.sql'))):
    db.executescript(open(f).read())
ok=lambda m: print('OK  ',m)
# plan
plan={"id":"cindy-muaythai"}
db.execute("insert into plans values ('cindy-muaythai','Cindy + Muay Thai',0)")
db.execute("insert into plan_versions values ('cindy-muaythai',1,0,?)",(json.dumps(plan),))
for e in [('backpack_row','Backpack rows','pull','reps','backpack'),('pushup','Push-ups','push','reps',None),('squat','Squats','legs','reps',None),('shadowbox','Shadowboxing','skill','seconds',None),('walk','Walk','mobility','seconds',None)]:
    db.execute("insert into exercises (id,name,category,unit,equipment) values (?,?,?,?,?)",e)
secs=[(0,'Warm up','warmup',1,300,0),(1,'Cindy','emom',10,60,0),(2,'Shadowboxing','intervals',3,150,60),(3,'Cool down','cooldown',1,300,0)]
for s in secs: db.execute("insert into plan_sections values ('cindy-muaythai',1,?,?,?,?,?,?)",s)
for t in [(0,'walk',None,300),(1,'backpack_row',8,None),(1,'pushup',10,None),(1,'squat',15,None),(2,'shadowbox',None,150),(3,'walk',None,300)]:
    db.execute("insert into plan_targets values ('cindy-muaythai',1,?,?,?,?)",t)
# session: 18:02 Bangkok
t0=int(datetime.datetime(2026,12,18,11,2,tzinfo=datetime.timezone.utc).timestamp()*1000)
t1=t0+32*60*1000+8000
db.execute("insert into sessions (id,plan_id,plan_version,started_at,ended_at,tz,utc_offset_min,status,feel,app_version,created_at,updated_at) values ('S1','cindy-muaythai',1,?,?,'Asia/Bangkok',420,'completed','hard','0.1',?,?)",(t0,t1,t0,t1))
res={(0,1):'full',(3,1):'full'}
for r in range(1,11): res[(1,r)]='most' if r==7 else 'full'
for r in range(1,4): res[(2,r)]='skipped' if r==3 else 'full'
for (si,r),v in res.items(): db.execute("insert into rounds (session_id,section_idx,round,result,updated_at) values ('S1',?,?,?,?)",(si,r,v,t0))
db.execute("insert into rep_logs values ('S1',1,7,'backpack_row',6,NULL,?)",(t0,))
db.execute("insert into pauses values ('S1',?,?, 'left_app',1,4)",(t0+500000,t0+595000))
db.execute("insert into events values ('E1','S1',?,'start',NULL,NULL,NULL)",(t0,))
ok('schema loads, sample session inserted')
print(db.execute("select local_start,local_week,weekday,local_hour,feel_score,planned_s,paused_s,active_s from v_sessions").fetchall())
r=db.execute("select rounds_total,rounds_full,rounds_skipped,completion from v_session_summary").fetchall(); assert r==[(15,13,1,0.917)], r; ok('summary view')
print(db.execute("select * from v_weekly_exercise order by exercise_id").fetchall())
print(db.execute("select section_name,round,avg_score,times_skipped from v_round_dropoff where section_idx=2").fetchall())
# constraints
def expect_fail(sql,args=(),why=''):
    try: db.execute(sql,args); print('FAIL',why); raise SystemExit(1)
    except sqlite3.Error as e: ok(f'{why} -> {e}')
expect_fail("delete from sessions where id='S1'",why='hard delete blocked by RESTRICT')
expect_fail("insert into rounds (session_id,section_idx,round,result,updated_at) values ('S1',1,11,'meh',0)",why='unknown result rejected')
expect_fail("insert into sessions (id,plan_id,plan_version,started_at,tz,utc_offset_min,status,app_version,created_at,updated_at) values ('S2','cindy-muaythai',9,0,'x',0,'completed','0',0,0)",why='session for missing plan version rejected')
expect_fail("insert into rounds (session_id,section_idx,round,result,updated_at) values ('S1',1,'two','full',0)",why='STRICT rejects text in integer column')
expect_fail("insert into events values ('E2','S1',0,'start',NULL,NULL,'{bad')",why='invalid JSON payload rejected')
# idempotent upsert (sync resend)
up="insert into rounds (session_id,section_idx,round,result,updated_at) values ('S1',1,7,'half',?) on conflict(session_id,section_idx,round) do update set result=excluded.result, updated_at=excluded.updated_at where excluded.updated_at > rounds.updated_at"
db.execute(up,(t0-1,)); r=db.execute("select result from rounds where section_idx=1 and round=7").fetchone(); assert r==('most',), r; ok('older resend ignored')
db.execute(up,(t0+1,)); r=db.execute("select result from rounds where section_idx=1 and round=7").fetchone(); assert r==('half',), r; ok('newer resend applied')
db.execute("insert into events values ('E1','S1',?,'start',NULL,NULL,NULL) on conflict(id) do nothing",(t0,)); ok('duplicate event resend is a no-op')
assert not db.execute('pragma foreign_key_check').fetchall(); ok('foreign key check clean')

# interest form
db.execute("insert into interest (id,created_at,would_use,pay_model,price_usd,price_other,worth_it,email,country,client_key) values ('i1',0,'yes','one_time',5,NULL,'more plans','a@b.co','TH','k')")
assert db.execute("select pay_model, answers, avg_price_usd from v_interest_summary").fetchall()==[('one_time',1,5.0)]
expect_fail("insert into interest (id,created_at,would_use,pay_model,email,client_key) values ('i2',0,'yes','weekly','a@b.co','k')",why='unknown pay model rejected')
ok('interest table and summary')
