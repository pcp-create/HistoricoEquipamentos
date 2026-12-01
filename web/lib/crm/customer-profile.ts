import {CrmError,text} from './model';
export function customerProfile(raw:unknown={}) {
 if(!raw || typeof raw!=='object' || Array.isArray(raw))throw new CrmError('Perfil do cliente inválido.');
 const value=raw as Record<string,unknown>;
 const partsType=text(value.partsType??'',20,false,'Tipo das peças');
 if(!['','original','aftermarket','mixed','unknown'].includes(partsType))throw new CrmError('Selecione um tipo de peças válido.');
 return {partsType,currentBrands:text(value.currentBrands??'',500,false,'Marcas atuais'),partsBrands:text(value.partsBrands??'',500,false,'Marcas das peças'),offeredBrands:text(value.offeredBrands??'',500,false,'Marcas oferecidas'),servicePartner:text(value.servicePartner??'',500,false,'Parceiro de assistência'),competitors:text(value.competitors??'',500,false,'Concorrentes'),profileNotes:text(value.profileNotes??'',2000,false,'Observações do perfil')};
}
