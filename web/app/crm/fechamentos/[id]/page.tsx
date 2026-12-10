import {cookies} from 'next/headers';
import {redirect,notFound} from 'next/navigation';
import CrmProposal from '@/components/crm-proposal';
export const dynamic='force-dynamic';
export default async function Page({params}:{params:Promise<{id:string}>}){const {id}=await params;if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))notFound();const jar=await cookies();if(!jar.has('m8-access')&&!jar.has('m8-refresh'))redirect('/login?next='+encodeURIComponent('/crm/fechamentos/'+id));return <CrmProposal id={id}/>;}
