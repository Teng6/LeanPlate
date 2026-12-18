import Link from "next/link";
import type { InputHTMLAttributes, ReactNode } from "react";
import { BentoCard } from "@/components/ui";

const linkClass = "text-[12px] font-bold text-[#F1F5F9]/60 transition hover:text-[#D8FE01]";

export function MealPlanShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#0C0D10] pb-10 text-[#F1F5F9]">
      <main className="mx-auto flex w-full max-w-[760px] flex-col px-4 pb-8 pt-5 sm:px-6 sm:pt-7">
        <header className="flex items-center justify-between gap-3">
          <Link href="/" className={linkClass}>← Today</Link>
          <nav aria-label="Meal plan pages" className="flex items-center gap-3 sm:gap-5">
            <Link href="/foods" className={linkClass}>Foods</Link>
            <Link href="/plans/make" className={linkClass}>Make plan</Link>
            <Link href="/plans" className={linkClass}>Saved</Link>
          </nav>
        </header>
        <h1 className="mt-6 text-[38px] font-extrabold leading-[1.05] tracking-[-1.7px] sm:text-[46px]">{title}</h1>
        {subtitle && <p className="mt-2 max-w-[560px] text-[13px] leading-5 text-[#F1F5F9]/60">{subtitle}</p>}
        {children}
      </main>
    </div>
  );
}

export function FormLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return <label htmlFor={htmlFor} className="block text-[10px] font-bold tracking-[1.3px] text-[#F1F5F9]/55">{children}</label>;
}

export function TextField({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="block min-w-0">
      <FormLabel>{label}</FormLabel>
      <input {...props} className={`mt-2 h-12 w-full min-w-0 rounded-[12px] border border-[#F1F5F9]/10 bg-[#0C0D10] px-3 text-[14px] font-semibold text-[#F1F5F9] outline-none focus:border-[#D8FE01] ${props.className ?? ""}`} />
    </label>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return <div role="alert" className="mt-4 rounded-[12px] border border-red-400/30 bg-red-400/10 px-3 py-3 text-[13px] leading-5 text-red-200">{children}</div>;
}

export function LoadingMessage({ children = "Loading…" }: { children?: ReactNode }) {
  return <p role="status" className="mt-6 text-center text-[13px] text-[#F1F5F9]/55">{children}</p>;
}

export function SectionCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <BentoCard className={`p-4 sm:p-5 ${className}`}>{children}</BentoCard>;
}

export const primaryButtonClass = "inline-flex min-h-11 items-center justify-center rounded-[12px] bg-[#D8FE01] px-4 text-[12px] font-extrabold text-[#0C0D10] transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButtonClass = "inline-flex min-h-11 items-center justify-center rounded-[12px] border border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.04] px-4 text-[12px] font-bold text-[#F1F5F9]/80 transition hover:border-[#D8FE01]/50 hover:text-[#D8FE01] disabled:opacity-50";

