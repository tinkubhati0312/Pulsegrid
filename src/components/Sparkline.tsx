interface SparklineProps {
  data: number[];
  positive: boolean;
  width?: number;
  height?: number;
}

export function Sparkline({
  data,
  positive,
  width = 84,
  height = 24,
}: SparklineProps) {
  if (data.length < 2) {
    return <span className="inline-block w-[84px] h-[24px]" aria-hidden="true" />;
  }

  let min = Infinity;
  let max = -Infinity;
  for (const val of data) {
    if (val < min) min = val;
    if (val > max) max = val;
  }
  const range = Math.max(max - min, 0.0001);
  const padY = 2;
  const usableH = height - padY * 2;
  const stepX = width / (data.length - 1);

  const points = data.map((val, idx) => {
    const x = idx * stepX;
    const y = padY + usableH - ((val - min) / range) * usableH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${points.join(' L ')}`;
  const areaPath = `${linePath} L ${width.toFixed(1)},${height} L 0,${height} Z`;
  const stroke = positive ? '#10B981' : '#EF4444';
  const fill = positive ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)';

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible shrink-0"
      aria-hidden="true"
    >
      <path d={areaPath} fill={fill} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
