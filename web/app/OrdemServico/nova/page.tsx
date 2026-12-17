import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import NewServiceOrder from "@/components/new-service-order";
import {activeCompanyIds} from '@/lib/company-names';
export const dynamic = "force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const jar = await cookies();
  if (!jar.has("m8-access") && !jar.has("m8-refresh"))
    redirect("/login?next=%2FOrdemServico%2Fnova");
  const params=await searchParams;
  const value=(key:string)=>typeof params[key]==='string'?params[key] as string:'';
  const closing=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value('closing'))&&activeCompanyIds.includes(value('company'))&&/^[1-9]\d*$/.test(value('customer'))&&/^[1-9]\d*$/.test(value('equipment'))
   ?{id:value('closing'),company:value('company'),customer:value('customer'),equipment:value('equipment'),customerName:value('customerName').slice(0,200),equipmentName:value('equipmentName').slice(0,200)}:undefined;
  return <NewServiceOrder closingIntent={closing}/>;
}
