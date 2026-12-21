import fs from 'node:fs';
import { loadGas } from '../src/backend/gasShim.js';
const code = fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
const store = {};
const SHEET_IDX=(k)=>store.Operations[0].indexOf(k); const g = loadGas(code, store); g.setup();
// pin 空、admin_password 空；首次密碼 = Title；另加 PC／SSL 測管理登入
store.Members.push(
  ['1','管理','V','DC1','KB0','M','','admin','','Y',''],
  ['2','甲','I','T2','KB1','M','','member','','Y',''],
  ['3','乙','I','T3','KB2','F','','member','','Y',''],
  ['4','丙','I','T4','KB3','F','','member','','Y',''],
  ['7','PC甲','IV','PC-1','KB1','M','','pc','','Y',''],
  ['8','SSL甲','SIII','SSL-2','KB2','M','','ssl','','Y','']
);
const ok=(r,msg)=>{ if(!r.ok) throw new Error(msg+': '+r.error); return r.data; };
const bad=(r,msg)=>{ if(r.ok) throw new Error('expected fail: '+msg); console.log('  expected fail:',msg,'->',r.error); };
const PIN='258013', PIN2='369147';
// ---- LG：管理登入用隊員編號 + Title；隊員冇管理權限 ----
const adminFirst=ok(g.call({action:'adminLogin',login_id:'1',password:'DC1'}),'admin first');
if(!adminFirst.user.must_set_pin) throw new Error('admin must_set_pin');
ok(g.call({action:'setPin',token:adminFirst.token,pin:PIN}),'admin setPin');
const A=ok(g.call({action:'adminLogin',login_id:'1',password:PIN}),'admin pin').token;
bad(g.call({action:'adminLogin',login_id:'2',password:'T2'}),'member no manage');
bad(g.call({action:'adminLogin',login_id:'1',password:'password123'}),'plaintext admin_password rejected');
bad(g.call({action:'adminLogin',login_id:'DC1',password:PIN}),'admin by title as id rejected');
// PC／SSL 可以管理登入
{const pc=ok(g.call({action:'adminLogin',login_id:'7',password:'PC-1'}),'pc manage');
 ok(g.call({action:'setPin',token:pc.token,pin:PIN}),'pc setPin');
 ok(g.call({action:'adminLogin',login_id:'7',password:PIN}),'pc pin login');
 const ssl=ok(g.call({action:'adminLogin',login_id:'8',password:'SSL-2'}),'ssl manage');
 ok(g.call({action:'setPin',token:ssl.token,pin:PIN}),'ssl setPin');}
const op=ok(g.call({action:'admin.saveOperation',token:A,op:{title:'T',date:'2099-01-01',manpower:'1',shifts:'A,B',deadline:'2099-01-01T00:00'}}),'save');
/** 以隊員編號登入；若首次則用 Title，並設 6 位秘碼 */
const first=(cas,pw)=>{const r=ok(g.call({action:'login',login_id:cas,password:pw}),'login '+cas); if(r.user.must_set_pin) ok(g.call({action:'setPin',token:r.token,pin:PIN}),'setPin '+cas); return r.token;};
// ---- LG：首次登入秘碼流程（ID=隊員編號，首次密碼=Title，剛好 6 位）----
{const r=ok(g.call({action:'login',login_id:'2',password:'T2'}),'first login');
 if(!r.user.must_set_pin) throw new Error('must_set_pin');
 bad(g.call({action:'listOperations',token:r.token}),'blocked before pin');
 bad(g.call({action:'setPin',token:r.token,pin:'111111'}),'weak same');
 bad(g.call({action:'setPin',token:r.token,pin:'123456'}),'weak seq');
 bad(g.call({action:'setPin',token:r.token,pin:'12a456'}),'not digits');
 bad(g.call({action:'setPin',token:r.token,pin:'25801'}),'5 digits');
 bad(g.call({action:'setPin',token:r.token,pin:'2580137'}),'7 digits');
 ok(g.call({action:'setPin',token:r.token,pin:PIN}),'setPin');
 ok(g.call({action:'listOperations',token:r.token}),'after pin');
 bad(g.call({action:'login',login_id:'2',password:'T2'}),'title no longer');
 bad(g.call({action:'login',login_id:'2',password:'2580'}),'4 digit pin rejected');
 const r2=ok(g.call({action:'login',login_id:'2',password:PIN}),'pin login');
 if(r2.user.must_set_pin) throw new Error('flag after pin');
 bad(g.call({action:'setPin',token:r2.token,pin:PIN2,old_pin:'000000'}),'change wrong old');
 ok(g.call({action:'setPin',token:r2.token,pin:PIN2,old_pin:PIN}),'change pin');
 ok(g.call({action:'login',login_id:'2',password:PIN2}),'new pin');
 const raw=store.Members.find(r=>String(r[0])==='2')[6]; if(!/^h:[0-9a-f]{16}:[0-9a-f]{64}$/.test(raw)) throw new Error('hash format '+raw);
 // LG-08：Sheet 冇明文密碼
 const row2=store.Members.find(r=>String(r[0])==='2'); if(String(row2[8])!=='') throw new Error('admin_password not empty');
 const row1=store.Members.find(r=>String(r[0])==='1'); if(String(row1[8])!=='') throw new Error('admin row still has plaintext');
}
const t2=first('2',PIN2);
bad(g.call({action:'login',login_id:'2',password:'070707'}),'old pin');
const _t4=first('4','T4');
const t3=first('3','T3');
bad(g.call({action:'register',token:t2,op_id:op.id}),'no shift');
const r2=ok(g.call({action:'register',token:t2,op_id:op.id,shift:'A',meal:true,parking:true,vehicle_no:'ab123',vehicle_type:'電單車',contact_phone:'9123 4567'}),'reg2');
const r3=ok(g.call({action:'register',token:t3,op_id:op.id,shift:'B'}),'reg3');
console.log(r2.status,r3.status);
bad(g.call({action:'register',token:t2,op_id:op.id,shift:'A'}),'dup');
bad(g.call({action:'admin.listRegistrations',token:t2,op_id:op.id}),'member admin');
ok(g.call({action:'withdraw',token:t2,reg_id:r2.id}),'withdraw');
const regs=ok(g.call({action:'admin.listRegistrations',token:A,op_id:op.id}),'list');
console.log(regs.map(r=>r.cas_no+':'+r.status).join(' '));
console.log(ok(g.call({action:'listOperations',token:t3}),'ops')[0].my.status);
console.log(ok(g.call({action:'admin.importMembers',token:A,members:[{cas_no:'5',name:'新',title:'M01-42'},{cas_no:'6',name:'調職',title:'T3'},{cas_no:'2',name:'甲改'}]}),'import'));
console.log(store.Members.slice(-3));
{const H=store.Members[0],M=store.Members.slice(1).map(r=>Object.fromEntries(H.map((h,i)=>[h,String(r[i])])));
 if(M.find(m=>m.cas_no==='5').platoon!=='KB4') throw new Error('platoon infer');
 if(M.find(m=>m.cas_no==='3').title!=='') throw new Error('title move');
 bad(g.call({action:'login',login_id:'3',password:'T3'}),'moved title old holder');
 ok(g.call({action:'login',login_id:'6',password:'T3'}),'moved title new holder');
 // LG-10：隊員／PC 唔可以重設；中隊指揮官可以；重設後用 Title
 bad(g.call({action:'admin.resetPin',token:t2,cas_no:'2'}),'member cannot reset');
 const pcTok=ok(g.call({action:'adminLogin',login_id:'7',password:PIN}),'pc for reset deny').token;
 bad(g.call({action:'admin.resetPin',token:pcTok,cas_no:'2'}),'pc cannot reset');
 ok(g.call({action:'admin.resetPin',token:A,cas_no:'2'}),'reset one');
 const rr=ok(g.call({action:'login',login_id:'2',password:'T2'}),'title after reset'); if(!rr.user.must_set_pin) throw new Error('reset flag');
 ok(g.call({action:'setPin',token:rr.token,pin:PIN}),'re-set after reset');
 // 批量重設（包括自己）
 ok(g.call({action:'admin.resetPin',token:A,cas_nos:['2','4','1']}),'batch reset incl self');
 const self=ok(g.call({action:'adminLogin',login_id:'1',password:'DC1'}),'commander after self-reset');
 if(!self.user.must_set_pin) throw new Error('self reset flag');
 ok(g.call({action:'setPin',token:self.token,pin:PIN}),'commander re-pin');
 const A2=ok(g.call({action:'adminLogin',login_id:'1',password:PIN}),'commander again').token;
 // 之後測試沿用 A2 作為管理員 token
 globalThis.__A=A2;
 if(!ok(g.call({action:'admin.listMembers',token:A2}),'list').some(m=>m.cas_no==='8'&&m.pin_set)) throw new Error('ssl pin_set');
}
const Afinal=globalThis.__A||A;
// cas 3 title 已被調職清空，但仍有秘碼
const t3tok=ok(g.call({action:'login',login_id:'3',password:PIN}),'t3 still pin').token;
const t4b=(()=>{ // batch reset 咗 4，要用 Title 再設
  const r=ok(g.call({action:'login',login_id:'4',password:'T4'}),'t4 after batch');
  ok(g.call({action:'setPin',token:r.token,pin:PIN}),'t4 re-pin');
  return ok(g.call({action:'login',login_id:'4',password:PIN}),'t4 pin').token;
})();
first('2','T2');
const rep=ok(g.call({action:'admin.reportData',token:Afinal}),'rep'); console.log(rep.operations.length,rep.registrations.length,rep.members.length);
const op2=ok(g.call({action:'admin.saveOperation',token:Afinal,op:{title:'O',date:'2099-02-01',muster_time:'18:00',dismiss_time:'08:00',overnight_allowed:'Y',deadline:'2099-02-01T12:00'}}),'save2');
const rp=ok(g.call({action:'register',token:t3tok,op_id:op2.id,parking:true,vehicle_no:'xy1',contact_phone:'61234567',overnight:true}),'reg park');
if(rp.park_from!=='18:00'||rp.park_to!=='08:00'||rp.overnight!=='Y') throw new Error('park defaults '+JSON.stringify(rp));
bad(g.call({action:'register',token:t4b,op_id:op.id,shift:'A',parking:true}),'parking no vehicle');
bad(g.call({action:'register',token:t4b,op_id:op.id,shift:'A',parking:true,vehicle_no:'Z1',contact_phone:'123'}),'parking bad phone');
if(r2.vehicle_type!=='電單車'||r2.contact_phone!=='91234567'||r2.park_status!=='') throw new Error('vehicle fields');
bad(g.call({action:'register',token:t4b,op_id:op.id,shift:'A',overnight:true}),'overnight not allowed');
bad(g.call({action:'admin.deleteRegistration',token:Afinal,reg_id:rp.id,confirm:'delete'}),'reg wrong confirm');
bad(g.call({action:'admin.deleteOperation',token:t3tok,op_id:op2.id,confirm:'Delete'}),'member delete op');
ok(g.call({action:'admin.deleteRegistration',token:Afinal,reg_id:rp.id,confirm:'Delete'}),'del reg');
bad(g.call({action:'admin.deleteOperation',token:Afinal,op_id:op.id}),'op no confirm');
const nRegs=store.Registrations.length;
const d=ok(g.call({action:'admin.deleteOperation',token:Afinal,op_id:op.id,confirm:'Delete'}),'del op');
if(store.Registrations.length!==nRegs-d.registrations||store.Operations.some(r=>r[0]===op.id)) throw new Error('delete op failed');
if(!store.Log.some(r=>r[2]==='deleteOperation')) throw new Error('no log');
console.log('deleted',d);
// ---- 分隊名額 Platoon quota ----
bad(g.call({action:'admin.saveOperation',token:Afinal,op:{title:'Q0',date:'2099-03-01',manpower:'5',q_kb1_main:'2',q_kb2_main:'2',deadline:'2099-03-01T08:00'}}),'sum mismatch');
bad(g.call({action:'admin.saveOperation',token:Afinal,op:{title:'Q0',date:'2099-03-01',q_kb1_main:'2',deadline:'2099-03-01T08:00'}}),'no manpower');
store.Members.push(['11','KB1甲','I','T11','KB1','M','','member','','Y',''],['12','KB1乙','I','T12','KB1','M','','member','','Y',''],['13','KB1丙','I','T13','KB1','F','','member','','Y',''],['21','KB2甲','I','T21','KB2','M','','member','','Y',''],['31','KB3甲','I','T31','KB3','M','','member','','Y','']);
const tk=(c)=>first(String(c),'T'+c);
const k11=tk('11'),k12=tk('12'),k13=tk('13'),k21=tk('21'),k31=tk('31');
const qop=ok(g.call({action:'admin.saveOperation',token:Afinal,op:{title:'Q',date:'2099-03-01',muster_time:'09:00',manpower:'3',q_kb1_main:'1',q_kb1_reserve:'1',q_kb2_main:'2',q_kb2_reserve:'0',deadline:'2099-03-01T08:00'}}),'save quota');
if(qop.manpower!=='3') throw new Error('manpower sum '+qop.manpower);
const a1=ok(g.call({action:'register',token:k11,op_id:qop.id}),'q1'); const a2=ok(g.call({action:'register',token:k12,op_id:qop.id}),'q2');
if(a1.status!=='confirmed'||a2.status!=='waitlist') throw new Error('quota status '+a1.status+a2.status);
bad(g.call({action:'register',token:k13,op_id:qop.id}),'KB1 full');
bad(g.call({action:'register',token:k31,op_id:qop.id}),'KB3 no quota');
const ml=ok(g.call({action:'listOperations',token:k13}),'ml').find(o=>o.id===qop.id);
if(ml.can_register!==false||ml.my_quota.main_used!==1) throw new Error('my_quota '+JSON.stringify(ml.my_quota));
const a3=ok(g.call({action:'register',token:k21,op_id:qop.id}),'kb2'); if(a3.status!=='confirmed') throw new Error('kb2');
ok(g.call({action:'admin.addRegistration',token:Afinal,op_id:qop.id,cas_no:'1'}),'kb0 add');
ok(g.call({action:'withdraw',token:k11,reg_id:a1.id}),'q withdraw');
const after=ok(g.call({action:'admin.listRegistrations',token:Afinal,op_id:qop.id}),'q list');
if(after.find(r=>r.id===a2.id).status!=='confirmed') throw new Error('reserve not promoted');
const ops=ok(g.call({action:'admin.listOperations',token:Afinal}),'aops').find(o=>o.id===qop.id);
console.log('by_platoon',JSON.stringify(ops.counts.by_platoon));
// ---- 正式輸出 Finalize：跨分隊後備補位 ----
store.Members.push(['22','KB2乙','I','T22','KB2','M','','member','','Y',''],['32','KB3乙','I','T32','KB3','M','','member','','Y',''],['41','KB4甲','I','T41','KB4','M','','member','','Y',''],['42','KB4乙','I','T42','KB4','M','','member','','Y','']);
const k32=tk('32'),k41=tk('41'),k42=tk('42'); tk('22');
const fop=ok(g.call({action:'admin.saveOperation',token:Afinal,op:{title:'F',date:'2099-04-01',muster_time:'09:00',manpower:'5',q_kb1_main:'3',q_kb1_reserve:'0',q_kb3_main:'1',q_kb3_reserve:'1',q_kb4_main:'1',q_kb4_reserve:'1',reserve_order:'KB4>KB3',deadline:'2099-04-01T08:00'}}),'fop');
if(fop.reserve_order!=='KB4>KB3>KB1>KB2') throw new Error('order '+fop.reserve_order);
ok(g.call({action:'register',token:k11,op_id:fop.id}),'f kb1');
ok(g.call({action:'register',token:k31,op_id:fop.id}),'f31'); const r32=ok(g.call({action:'register',token:k32,op_id:fop.id}),'f32');
ok(g.call({action:'register',token:k41,op_id:fop.id}),'f41'); const r42=ok(g.call({action:'register',token:k42,op_id:fop.id}),'f42');
if(r32.status!=='waitlist'||r42.status!=='waitlist') throw new Error('reserve');
const fin=ok(g.call({action:'admin.finalizeOperation',token:Afinal,op_id:fop.id}),'finalize');
console.log('finalize',JSON.stringify(fin));
if(fin.filled.length!==2||fin.filled[0].from!=='KB4'||fin.filled[1].from!=='KB3'||fin.filled[0].to!=='KB1') throw new Error('fill order');
bad(g.call({action:'register',token:k21,op_id:fop.id}),'after finalize');
const aop=ok(g.call({action:'admin.saveOperation',token:Afinal,op:{title:'Auto',date:'2099-05-01',muster_time:'09:00',manpower:'1',q_kb1_main:'1',deadline:'2099-05-01T08:00'}}),'aop');
const row=store.Operations.find(r=>r[0]===aop.id); row[SHEET_IDX('deadline')]='2000-01-01T00:00';
ok(g.call({action:'me',token:Afinal}),'me');
ok(g.call({action:'myRegistrations',token:k11}),'trigger lazy');
const aop2=ok(g.call({action:'admin.listOperations',token:Afinal}),'l').find(o=>o.id===aop.id);
if(aop2.status!=='closed'||!aop2.finalized_at||aop2.finalized_by!=='system') throw new Error('auto finalize '+JSON.stringify(aop2));
// 登入鎖定（用唔再需要嘅帳號）
for(let i=0;i<5;i++) g.call({action:'login',login_id:'42',password:'99'});
bad(g.call({action:'login',login_id:'42',password:PIN}),'locked');
console.log('ALL OK');

// ---- phase2 OF：截止必填、名額含 KB0、泊車開關 ----
{
  bad(g.call({action:'admin.saveOperation',token:Afinal,op:{title:'NoDeadline',date:'2099-02-01'}}),'deadline required');
  const sug={title:'P2',date:'2099-02-01',date_end:'2099-02-02',muster_time:'09:00',deadline:'2099-02-01T08:00',manpower:'20',home_team:'KB1',kb_is_main:'Y',
    q_kb0_main:'0',q_kb1_main:'10',q_kb1_reserve:'0',q_kb2_main:'4',q_kb2_reserve:'2',q_kb3_main:'3',q_kb3_reserve:'2',q_kb4_main:'3',q_kb4_reserve:'2',
    parking_provided:'N',overnight_allowed:'N',uniform:'便服 Civilian Clothes'};
  const op2=ok(g.call({action:'admin.saveOperation',token:Afinal,op:sug}),'save phase2');
  if(op2.date_end!=='2099-02-02') throw new Error('date_end');
  if(op2.parking_provided!=='N') throw new Error('parking_provided');
  // KB0 非 0 計入總和
  bad(g.call({action:'admin.saveOperation',token:Afinal,op:{...sug,title:'KB0bad',q_kb0_main:'1'}}),'kb0 breaks total');
  ok(g.call({action:'admin.saveOperation',token:Afinal,op:{...sug,title:'KB0ok',manpower:'21',q_kb0_main:'1'}}),'kb0 in total');
}

console.log('backend tests OK including phase2');
