import { AlertCircle, CheckCircle2, Clock, FileText, XCircle } from 'lucide-react';

export function StatusText({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  let label = status.replace(/_/g, ' ');
  let colorClass = 'text-slate-700';
  let Icon = Clock;

  if (['CONFIRMED', 'COMPLETED', 'VERIFIED', 'ACCEPTED', 'APPROVED', 'RESOLVED'].includes(normalized)) {
    colorClass = 'text-emerald-700';
    Icon = CheckCircle2;
  } else if (['QUOTATION_SENT', 'UNDER_REVIEW', 'IN_PROGRESS', 'INVESTIGATING'].includes(normalized)) {
    colorClass = 'text-sky-700';
    Icon = FileText;
  } else if (['ADDITIONAL_INFORMATION_REQUIRED', 'PENDING', 'OPEN', 'REQUESTED'].includes(normalized)) {
    colorClass = 'text-amber-700';
    Icon = AlertCircle;
  } else if (['REJECTED', 'CANCELLED', 'EXPIRED', 'SUSPENDED', 'HIDDEN'].includes(normalized)) {
    colorClass = 'text-rose-700';
    Icon = XCircle;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${colorClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label.charAt(0) + label.slice(1).toLowerCase()}</span>
    </span>
  );
}

export function SafeAvatar({
  src,
  alt,
  className = 'w-14 h-14 rounded-xl object-cover',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  if (!src) {
    return (
      <div
        className={`${className} bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 font-semibold text-sm shrink-0`}
        aria-label={alt}
      >
        {alt
          .split(' ')
          .slice(0, 2)
          .map((w) => w[0])
          .join('')
          .toUpperCase()}
      </div>
    );
  }
  return <img src={src} alt={alt} referrerPolicy="no-referrer" className={`${className} bg-slate-100 shrink-0`} />;
}
