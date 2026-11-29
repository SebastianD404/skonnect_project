import Link from "next/link";

export default function SystemAdminPageHeader({
  section,
  title,
  subtitle,
}: {
  section: string;
  title: string;
  subtitle: string;
}) {
  return (
    <>
      <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
        <Link href="/system-admin" className="hover:text-slate-900">
          System Admin
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-slate-900">{section}</span>
      </div>

      <header className="space-y-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
          System Admin
        </p>
        <h1 className="text-4xl font-black text-slate-950 sm:text-5xl">{title}</h1>
        <p className="max-w-2xl text-sm text-slate-600">{subtitle}</p>
      </header>
    </>
  );
}
