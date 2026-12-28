import {preventiveOpportunityContext} from '@/lib/crm/preventive-opportunity';
import {closingOrderChoices,closingOrderContext,closingForOrder,createClosing,finalizeClosing,cancelClosing} from '@/lib/crm/closings';
import {taskOpportunityContext} from '@/lib/crm/task-opportunity';
import {opportunityEquipment} from '@/lib/crm/opportunity-equipment';
import {crmSellerScope,assertCrmVisibility} from '@/lib/crm/visibility';
import {database} from '@/lib/db';
import {crmAnalytics} from "@/lib/crm/analytics";
import {createLead} from "@/lib/crm/leads";
import {visitOpportunityContext} from "@/lib/crm/visit-opportunity";
import {stageLimitSettings,saveStageLimits} from '@/lib/crm/stage-limit-store';
import {prepareExternalDelivery,confirmExternalDelivery} from '@/lib/crm/proposal-external-delivery';
import {approveProposalItem} from '@/lib/crm/item-price-approval';
import {priceManager} from '@/lib/crm/price-manager';
import {TaskInputError} from '@/lib/tasks/store';
import {restorePendingMinimum} from '@/lib/crm/temporary-minimum';
import {priceReview} from '@/lib/crm/price-approval';
import {applyProposalTaxType} from '@/lib/crm/proposal-tax-type';
import {taxBudgetTypes,hydrateProductTaxes} from '@/lib/crm/product-taxes';
import {proposalDraft} from '@/lib/crm/model';
import {productAverageCosts} from '@/lib/crm/product-costs';
import {crmDirectory} from "@/lib/crm/directory";
import {requireUser,sameOrigin,Unauthorized,Forbidden} from '@/lib/auth';
import {accessRecord} from '@/lib/admin-store';
import {canOpenPath,userModules} from '@/lib/user-modules';
import {catalogs,crmOverview,listCrm,getOpportunity,getProposal,saveOpportunity,createProposal,saveProposal,saveCatalog} from '@/lib/crm/store';
import {beginConversion,continueConversion} from '@/lib/crm/conversion';
import {CrmError} from '@/lib/crm/model';
import {QuoteValidation} from '@/lib/quotes/types';
import {OrderInputError} from '@/lib/service-orders/model';
import {CustomerEmailError} from '@/lib/service-scheduling/customer-email';
import {changeProposalReview,cancelProposal} from '@/lib/crm/proposal-review-store';
import {sendProposalEmail,prepareProposalEmail,proposalEmailDetails,proposalEmailSettings,saveProposalEmailSettings,resolveProposalEmail} from '@/lib/crm/proposal-email';
export const runtime='nodejs';
export const maxDuration=120;
const json=(b:unknown,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'private, no-store'}});
function failure(e:unknown){const known=e instanceof TaskInputError||e instanceof CrmError||e instanceof OrderInputError||e instanceof QuoteValidation||e instanceof CustomerEmailError;return json({error:e instanceof Unauthorized?'Sessão expirada.':e instanceof Forbidden?'Acesso não permitido.':known?e.message:'Não foi possível concluir. Atualize os dados antes de tentar novamente.'},e instanceof Unauthorized?401:e instanceof Forbidden?403:known?400:503);}
export async function GET(req:Request){try{const user=await requireUser();const p=new URL(req.url).searchParams;const scope=await crmSellerScope(user.email);for(const key of ['proposal','proposalEmail'])if(p.has(key))await assertCrmVisibility('proposal',p.get(key)||'',scope);if(p.has('opportunity'))await assertCrmVisibility('opportunity',p.get('opportunity')||'',scope);if(p.has('closingForOrder')){if(!canOpenPath(userModules(await accessRecord(user.email)),'/crm'))throw new Forbidden();const closing=await closingForOrder(p.get('company'),p.get('orderId'));if(closing)await assertCrmVisibility('proposal',closing.id,scope);return json({closing});}if(p.has('preventiveOpportunity'))return json(await preventiveOpportunityContext(p.get('preventiveOpportunity')||'',p.get('equipment')||'',user.email));if(p.has('closingOrders'))return json(await closingOrderChoices(p.get('q')||'',p.get('company')||'',Number(p.get('page')||1)));if(p.has('closingOrder'))return json(await closingOrderContext(p.get('company'),p.get('closingOrder')));if(p.has('stageLimits')){if(!canOpenPath(userModules(await accessRecord(user.email)),'/configuracoes/cadastros/crm'))throw new Forbidden();return json(await stageLimitSettings());}if(p.has('proposalEmailSettings')){if(!canOpenPath(userModules(await accessRecord(user.email)),'/configuracoes/cadastros/crm'))throw new Forbidden();return json(await proposalEmailSettings(p.get('mode')==='closing'));}return json(p.has('opportunityEquipment')?await opportunityEquipment(p.get('customer')||'',p.get('lead')||'',p.get('q')||'',Number(p.get('page')||1)):p.has('proposalEmail')?{...await proposalEmailDetails(p.get('proposalEmail')||'',user.email),canConfigure:canOpenPath(userModules(await accessRecord(user.email)),'/configuracoes/cadastros/crm')}:p.has('taxTypes')?{rows:await taxBudgetTypes(p.get('company')||'')}:p.has('productCosts')?{rows:await productAverageCosts(p.get('company')||'',(p.get('codes')||'').split(',').filter(Boolean))}:['leads','customers','contacts'].includes(p.get('kind')||'')?await crmDirectory(p.get('kind')!,p.get('q')||'',Number(p.get('page')||1),user.email,undefined,p.get('sort')||'',p.get('direction')||'asc'):p.has('taskOpportunity')?await taskOpportunityContext(p.get('taskOpportunity')||'',user.email):p.has('visitOpportunity')?await visitOpportunityContext(p.get('visitOpportunity')||'',user.email):p.has('catalogs')?await catalogs():p.has('analytics')?await crmAnalytics(Number(p.get('days')||30),p.get('seller')||'',p.get('analyticsType')||'',p.get('analyticsStatus')||'',p.get('estimator')||'',scope,p.get('analyticsDay')||'',p.get('analyticsCreator')||'',p.get('analyticsOpportunityCreator')||''):p.has('overview')?await crmOverview(scope):p.has('opportunity')?await getOpportunity(p.get('opportunity')||'',scope,user.email):p.has('proposal')?{...await getProposal(p.get('proposal')||''),currentUser:user.email,canManageProposalReview:priceManager(await accessRecord(user.email)),canApproveItemPrice:priceManager(await accessRecord(user.email)),currentUserIsAdmin:((record)=>record?.enabled===true&&record.role==='admin')(await accessRecord(user.email))}:await listCrm(p.get('kind')||'opportunities',p.get('q')||'',Number(p.get('page')||1),p.get('status')||'',p.get('mine')==='1'&&!scope?user.email:'',scope,p.get('sort')||'',p.get('direction')||'asc'));}catch(e){return failure(e);}}
export async function POST(req:Request){if(!sameOrigin(req))return json({error:'Origem inválida.'},403);try{
 const user=await requireUser(),body=await req.text();if(body.length>1400000)return json({error:'Solicitação muito grande.'},413);let b;try{b=JSON.parse(body);}catch{throw new CrmError('Dados inválidos.');}
 const scope=await crmSellerScope(user.email);
 if(scope){
  if(b.action==='save-opportunity'){
   if(b.id&&(await database().query('SELECT id FROM crm_opportunities WHERE id=$1',[b.id])).rows.length)await assertCrmVisibility('opportunity',b.id,scope);
  }else if(b.action==='create-proposal')await assertCrmVisibility('opportunity',b.opportunityId,scope);
  else if(b.action==='convert')await assertCrmVisibility('proposal',b.proposalId,scope);
  else if(['advance','retry'].includes(b.action)){
   const link=(await database().query('SELECT proposal_id FROM crm_order_links WHERE id=$1',[b.id])).rows[0];
   if(!link)throw new Forbidden();await assertCrmVisibility('proposal',link.proposal_id,scope);
  }else if(['finalize-closing','cancel-closing','price-review','prepare-external-delivery','confirm-external-delivery','approve-item-price','cancel-proposal','save-proposal','request_price_approval','reopen_proposal','request_review','complete_review','send-proposal-email','prepare-proposal-email','resolve-proposal-email','proposal-email-contact'].includes(b.action))await assertCrmVisibility('proposal',b.id,scope);
 }
 switch(b.action){
 case 'create-closing':if(!canOpenPath(userModules(await accessRecord(user.email)),'/crm'))throw new Forbidden();return json(await createClosing(b,user.email,scope));
 case 'finalize-closing':return json(await finalizeClosing(b,user.email));
 case 'cancel-closing':if(!canOpenPath(userModules(await accessRecord(user.email)),'/crm'))throw new Forbidden();return json(await cancelClosing(b,user.email));
 case 'create-lead':return json(await createLead(b,user.email));
 case 'save-stage-limits':if(!canOpenPath(userModules(await accessRecord(user.email)),'/configuracoes/cadastros/crm'))throw new Forbidden();return json(await saveStageLimits(b,user.email));
 case 'restore-minimum':return json(await restorePendingMinimum(Number(b.restorationId),user.email));
 case 'price-review':return json(await priceReview(b.id,b.orderType));
 case 'prepare-external-delivery':return json(await prepareExternalDelivery(b,user.email));
 case 'confirm-external-delivery':return json(await confirmExternalDelivery(b,user.email));
 case 'approve-item-price':return json(await approveProposalItem(b,user.email));
 case 'request-price-approval':throw new CrmError('Solicite a revisão da proposta e aprove cada produto abaixo do mínimo.');
 case 'simulate-taxes':return json({draft:await hydrateProductTaxes(await applyProposalTaxType(proposalDraft(b.draft),b.typeId))});
 case 'save-opportunity':return json(await saveOpportunity(b,user.email));
 case 'create-proposal':return json(await createProposal(b,user.email));
 case 'cancel-proposal':return json(await cancelProposal(b,user.email));
 case 'save-proposal':return json(await saveProposal(b,user.email));
 case 'request_price_approval':case 'reopen_proposal':case 'request_review':case 'complete_review':return json(await changeProposalReview(b,user.email));
 case 'send-proposal-email':return json(await sendProposalEmail(b,user.email));
 case 'prepare-proposal-email':return json(await prepareProposalEmail(b));
 case 'resolve-proposal-email':return json(await resolveProposalEmail(b,user.email));
 case 'proposal-email-contact':return json(await proposalEmailDetails(b.id,user.email,b.contact));
 case 'save-proposal-email-settings':if(!canOpenPath(userModules(await accessRecord(user.email)),'/configuracoes/cadastros/crm'))throw new Forbidden();return json(await saveProposalEmailSettings(b.config,user.email,b.mode==='closing'));
 case 'save-catalog':return json(await saveCatalog(b,user.email));
 case 'convert':return json(await beginConversion(b,user.email));
 case 'advance':case 'retry':return json(await continueConversion(b,user.email));
 default:throw new CrmError('Ação inválida.');
 }
 }catch(e){return failure(e);}}
