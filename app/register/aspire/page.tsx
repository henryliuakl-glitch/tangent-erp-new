import Link from "next/link";

export default function RegisterAspire() {
  return <main className="flex min-h-screen items-center justify-center bg-[#f5f6fc] p-6">
    <section className="erp-surface w-full max-w-md space-y-4 p-8">
      <p className="text-xs font-semibold tracking-[0.16em] text-slate-400">ASPIRE ACADEMY LIMITED</p>
      <h1 className="text-2xl font-bold">账号由管理员开通</h1>
      <Link href="/login" className="inline-flex rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">去登录</Link>
    </section>
  </main>;
}
