"use client";
import {useState} from "react";
import Link from "next/link";
import {createClient} from "@/lib/supabase/client";
export default function RegisterAspire(){
 const [msg,setMsg]=useState(""); const [busy,setBusy]=useState(false);
 async function submit(e:React.FormEvent<HTMLFormElement>){
 e.preventDefault();setBusy(true);setMsg(""); const f=new FormData(e.currentTarget);
 try{const db=createClient();const email=String(f.get("email")).trim();const name=String(f.get("name")).trim();const password=String(f.get("password"));
 const {data:{user:existing}}=await db.auth.getUser();
 if(existing){
 if(existing.email?.toLowerCase()!==email.toLowerCase())throw new Error("Sign out before applying with another email.");
 const {error}=await db.from("aspire_members").insert({user_id:existing.id,email:existing.email,full_name:name}); if(error)throw error;
 setMsg("Application submitted. Henry must approve your access.");return;
 }
 if(password.length<8)throw new Error("Use at least eight characters.");
 const {data,error}=await db.auth.signUp({email,password,options:{data:{aspire_application:true,full_name:name},emailRedirectTo:window.location.origin+"/login"}});
 if(error)throw error;
 if(data.session&&data.user){const {error:applyError}=await db.from("aspire_members").insert({user_id:data.user.id,email,full_name:name});if(applyError&&applyError.code!=="23505")throw applyError;}
 setMsg("Check your email to verify your account, then sign in. Your application requires Henry's approval.");
 }catch(e){setMsg(e instanceof Error?e.message:String((e as {message?:string})?.message||"Unable to submit"));}finally{setBusy(false);}
 }
 return <main className="min-h-screen bg-slate-100 p-6 flex items-center justify-center"><form onSubmit={submit} className="bg-white rounded-2xl shadow p-8 max-w-md w-full space-y-4"><h1 className="text-2xl font-bold">Create an ERP account</h1><label className="block">Entity<select className="block w-full border rounded p-3" required name="entity"><option value="aspire">Aspire Academy Limited</option></select></label><label className="block">Full name<input name="name" required maxLength={150} className="block w-full border rounded p-3"/></label><label className="block">Email<input name="email" type="email" required className="block w-full border rounded p-3"/></label><label className="block">Password (new accounts only)<input name="password" type="password" autoComplete="new-password" className="block w-full border rounded p-3"/></label><button disabled={busy} className="bg-indigo-600 text-white rounded p-3 w-full">Submit application</button><p role="status">{msg}</p><Link href="/login">Back to login</Link></form></main>;
}
