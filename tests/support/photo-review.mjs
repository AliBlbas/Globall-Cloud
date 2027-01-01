// Real edge handler with only the database fixture simulated. No external I/O.
import {edgeFunction,fixtures} from '../harness/edge-function.mjs';
export const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export const load=id(91), item=id(11);
export async function photoReview(size=15){
  const serve=await edgeFunction('cargo-loads');
  for(const key of Object.keys(fixtures)) delete fixtures[key];
  fixtures.staff=['super_admin','admin','warehouse_uae','warehouse_erbil','warehouse_china','accountant','operations'].map(role=>({
    id:role,role,is_active:true,branch:role==='operations'?'china':'all',full_name:'Sample'
  }));
  const entries=Array.from({length:size},(_,i)=>({index:i,path:'cargo/'+load+'/dubai/'+(i+1)+'.jpg',
    before:i===0?'REF-0001':null,match:false}));
  const state={entries,writes:0,branch:'shipped',customer_id:id(71),gc:'GC-340',parcel:id(159),
    conflict:'JTE30000000003',carrier:'JTE30000000001'};
  fixtures.__rpcResults={
    cargo_dubai_photo_review_v1(a){
      const miss=entries.filter(e=>!e.before).length;
      const stats={total:size,linked:size-entries.length,refs:entries.length-miss,missing:miss,
        matches:entries.filter(e=>e.match).length,blocked:0};
      return {...stats,lines:entries.length||a.p_item?[{...stats,id:item,load_id:load,load_code:'D4',mode:'land',name:'Example',
        status:state.branch,customer_id:state.customer_id,gc_code:state.gc,item_type:'SHEIN',updated_at:'2026-12-31T20:59:59Z',
        entries:a.p_item?entries:null}]:[]};
    },
    cargo_check_dubai_photos_v1({p_changes,p_plan}){
      const other=p_changes.find(v=>v.tracking===state.conflict);
      if(other)return {conflict:other.index};
      if(!p_plan)return {plan:p_changes.map(c=>({index:c.index,tracking:c.tracking,parcel:c.tracking===state.carrier?state.parcel:null,
        repeated:p_changes.filter(e=>e.tracking===c.tracking).length>1}))};
      state.writes++;
      for(const c of p_changes){
        const i=entries.findIndex(r=>r.index===c.index);
        if(c.tracking===state.carrier)entries.splice(i,1);
        else entries[i].before=c.tracking;
      }
      return {saved:p_changes.length};
    }
  };
  const call=(data,who='super_admin')=>serve({action:'dubai_photo_review',data},who);
  return {state,fixtures,call};
}
