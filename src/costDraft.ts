export type MaterialDraft={name:string;qty:string;price:string};
export function costDraft(materials:MaterialDraft[],labor:string){
 const amount=(value:string)=>value.trim()===''?0:Number(value);
 const rows=materials.map(m=>({name:m.name.trim(),qty:Number(m.qty),price:amount(m.price)}));
 const laborValue=amount(labor);
 let error='';
 if(!Number.isFinite(laborValue)||laborValue<0||laborValue>99999)error='人工费需在 0～99999 元之间';
 for(let i=0;i<rows.length&&!error;i++){
  const m=rows[i];
  if(!m.name)error=`第 ${i+1} 项材料：请填写名称，或删除未使用的材料行`;
  else if(!Number.isFinite(m.qty)||m.qty<=0||m.qty>999)error=`第 ${i+1} 项材料：数量需大于 0，且不超过 999`;
  else if(!Number.isFinite(m.price)||m.price<0||m.price>99999)error=`第 ${i+1} 项材料：单价需在 0～99999 元之间`;
 }
 return {materials:rows,labor:laborValue,error,total:rows.reduce((s,m)=>s+(Number.isFinite(m.qty*m.price)?m.qty*m.price:0),0)+(Number.isFinite(laborValue)?laborValue:0)};
}
