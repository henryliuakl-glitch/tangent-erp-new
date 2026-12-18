import Link from "next/link";
import {redirect} from "next/navigation";
import {createClient} from "@/lib/supabase/server";
import AspireWorkspace from "./workspace";
export const dynamic="force-dynamic";
export default async function AspirePage(){
 const db=await createClient(); const {data:{user}}=await db.auth.getUser();
 if(!user)redirect("/login");
 const {data:member,error}=await db.from("aspire_members").select("*").eq("user_id",user.id).maybeSingle();
 if(error)return <main className="p-8">Unable to verify Aspire access.</main>;
 if(!member)return <main className="p-8"><h1>Aspire Academy Limited</h1><Link href="/register/aspire">Apply for access</Link><p><Link href="/">Back to ERP</Link></p></main>;
 return <AspireWorkspace member={member}/>;
}
