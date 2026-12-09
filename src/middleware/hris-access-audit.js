import { randomUUID } from 'node:crypto';
import { sequelize } from '../config/database.js';

export const hrisAccessAudit = (request,response,next) => {
  response.on('finish', () => {
    if (!request.user?.id) return;
    const path=String(request.originalUrl||request.url||'').split('?')[0].slice(0,180);
    const action=request.method==='GET' ? (path.endsWith('.csv')||path.includes('/export')?'export':'read') : 'write';
    const anonymousSurvey=request.method==='POST'&&path.includes('/surveys/')&&path.endsWith('/responses');
    sequelize.query(`INSERT INTO hr_governance_audit(id,actor_id,action,record_type,after_data,ip_address)
      VALUES(:id,:actorId,:action,:recordType,:data::jsonb,:ipAddress::inet)`,{replacements:{id:randomUUID(),actorId:anonymousSurvey?null:request.user.id,
        action,recordType:`endpoint:${path}`.slice(0,60),data:JSON.stringify({method:request.method,statusCode:response.statusCode}),
        ipAddress:anonymousSurvey?null:(request.ip||null)}}).catch(()=>{});
  });
  next();
};
