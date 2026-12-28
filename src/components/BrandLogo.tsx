import physioLogo from '../assets/PhysioLogo.png';

export function BrandLogo({
  size = 'md',
  showWordmark = true,
}: {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}) {
  const imageSize = size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-12 w-12' : 'h-9 w-9';
  const textSize = size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <span className="inline-flex items-center gap-2.5">
      <img src={physioLogo} alt="PhysioConnect" className={`${imageSize} shrink-0 object-contain`} />
      {showWordmark && (
        <span className={`${textSize} font-bold tracking-tight text-slate-900 whitespace-nowrap`}>
          PhysioConnect
        </span>
      )}
    </span>
  );
}
