import { useState, useRef, useEffect } from 'react';

interface OrderChartProps {
  title: string;
  data: { date: string; value: number }[];
  maxValue: number;
  height?: number;
}

export default function OrderChart({ title, data, maxValue, height = 400 }: OrderChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ x: number; y: number } | null>(null);
  const [chartWidth, setChartWidth] = useState(1200);

  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Responsive chart dimensions
  useEffect(() => {
    const updateChartWidth = () => {
      if (containerRef.current) {
        const containerWidth = containerRef.current.offsetWidth;
        if (containerWidth < 640) {
          setChartWidth(400);
        } else if (containerWidth < 1024) {
          setChartWidth(600);
        } else {
          setChartWidth(1200);
        }
      }
    };

    updateChartWidth();
    window.addEventListener('resize', updateChartWidth);
    return () => window.removeEventListener('resize', updateChartWidth);
  }, []);

  const chartHeight = height;
  const padding = { top: 30, right: 15, bottom: 80, left: 30 };
  const graphWidth = chartWidth - padding.left - padding.right;
  const graphHeight = chartHeight - padding.top - padding.bottom;

  // Calculate points for the line with smooth curves
  const points = data.map((item, index) => {
    const x = padding.left + (index / (data.length - 1)) * graphWidth;
    const y = padding.top + graphHeight - (item.value / maxValue) * graphHeight;
    return { x, y, value: item.value, date: item.date, index };
  });

  // Create smooth curvy path using cubic Bezier curves that stay above x-axis
  const createSmoothPath = () => {
    if (points.length < 2) return '';
    if (points.length === 2) {
      return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
    }

    const xAxisY = padding.top + graphHeight; // X-axis position (bottom of chart)

    let path = `M ${points[0].x} ${points[0].y}`;

    // Use cubic Bezier curves for smooth, curvy transitions
    for (let i = 0; i < points.length - 1; i++) {
      const current = points[i];
      const next = points[i + 1];

      let cp1x, cp1y, cp2x, cp2y;

      if (i === 0) {
        // First segment: create smooth curve towards next point
        const dx = next.x - current.x;
        const dy = next.y - current.y;
        cp1x = current.x + dx * 0.4;
        cp1y = current.y + dy * 0.4;
        cp2x = current.x + dx * 0.6;
        cp2y = current.y + dy * 0.6;
      } else if (i === points.length - 2) {
        // Last segment: create smooth curve from previous point
        const prev = points[i - 1];
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        cp1x = current.x + dx * 0.2;
        cp1y = current.y + dy * 0.2;
        cp2x = next.x - dx * 0.2;
        cp2y = next.y - dy * 0.2;
      } else {
        // Middle segments: use Catmull-Rom style control points for smooth curves
        const prev = points[i - 1];
        const nextNext = points[i + 2];

        // Calculate tangent vectors for smooth curve
        const t1x = (next.x - prev.x) * 0.3;
        const t1y = (next.y - prev.y) * 0.3;
        const t2x = (nextNext.x - current.x) * 0.3;
        const t2y = (nextNext.y - current.y) * 0.3;

        cp1x = current.x + t1x;
        cp1y = current.y + t1y;
        cp2x = next.x - t2x;
        cp2y = next.y - t2y;
      }

      // Constrain control points to prevent curve from going below x-axis
      // Find the minimum Y value among current, next, and x-axis
      const minAllowedY = Math.min(current.y, next.y, xAxisY);

      // Ensure control points don't go below the minimum allowed Y
      cp1y = Math.max(cp1y, minAllowedY);
      cp2y = Math.max(cp2y, minAllowedY);

      // Also ensure they don't go below x-axis
      cp1y = Math.min(cp1y, xAxisY);
      cp2y = Math.min(cp2y, xAxisY);

      // Additional constraint: ensure control points create smooth curves
      // by keeping them within reasonable bounds relative to data points
      const maxY = Math.max(current.y, next.y);
      cp1y = Math.min(cp1y, maxY + (maxY - minAllowedY) * 0.2);
      cp2y = Math.min(cp2y, maxY + (maxY - minAllowedY) * 0.2);

      path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${next.x} ${next.y}`;
    }

    return path;
  };

  const smoothPath = createSmoothPath();

  // Create area path (for gradient fill)
  const areaPath = `${smoothPath} L ${points[points.length - 1]?.x || 0} ${padding.top + graphHeight} L ${points[0]?.x || 0} ${padding.top + graphHeight} Z`;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || !containerRef.current) return;

    const svgRect = svgRef.current.getBoundingClientRect();
    const containerRect = containerRef.current.getBoundingClientRect();
    const scaleX = svgRect.width / chartWidth;
    const mouseX = (e.clientX - svgRect.left) / scaleX;
    const mouseY = (e.clientY - svgRect.top) / scaleX;

    // Find the nearest point
    let nearestIndex = 0;
    let minDistance = Infinity;

    points.forEach((point) => {
      const distance = Math.abs(mouseX - point.x);
      if (distance < minDistance) {
        minDistance = distance;
        nearestIndex = point.index;
      }
    });

    // Only show tooltip if mouse is within the graph area
    if (
      mouseX >= padding.left &&
      mouseX <= padding.left + graphWidth &&
      mouseY >= padding.top &&
      mouseY <= padding.top + graphHeight
    ) {
      setHoveredIndex(nearestIndex);
      const tooltipX = e.clientX - containerRect.left;
      const tooltipY = e.clientY - containerRect.top - 50;
      setTooltipPosition({ x: tooltipX, y: tooltipY });
    } else {
      setHoveredIndex(null);
      setTooltipPosition(null);
    }
  };

  const handleMouseLeave = () => {
    setHoveredIndex(null);
    setTooltipPosition(null);
  };

  return (
    <div className="bg-white rounded-xl shadow-lg border border-neutral-200 p-2 sm:p-3 md:p-4 hover:shadow-xl transition-shadow duration-300">
      {/* Chart Header */}
      <h3 className="mb-2 sm:mb-4 text-base sm:text-lg md:text-xl font-bold text-neutral-900">{title}</h3>

      {/* Chart */}
      <div
        ref={containerRef}
        className="w-full relative overflow-hidden"
      >
        <svg
          ref={svgRef}
          width={chartWidth}
          height={chartHeight}
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full h-auto"
          preserveAspectRatio="xMidYMid meet"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        >
          {/* Gradient Definitions */}
          <defs>
            <linearGradient id={`gradient-${title.replace(/\s+/g, '-')}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ccfbf1" stopOpacity="0.2" />
              <stop offset="50%" stopColor="#ccfbf1" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#ccfbf1" stopOpacity="0" />
            </linearGradient>
            <filter id={`glow-${title.replace(/\s+/g, '-')}`}>
              <feGaussianBlur stdDeviation="4" result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Grid Lines */}
          {(() => {
            // For maxValue 20, show grid at 0, 5, 10, 15, 20; for others show proportional
            const ratios = maxValue === 20
              ? [0, 0.25, 0.5, 0.75, 1]
              : [0, 0.25, 0.5, 0.75, 1];

            return ratios.map((ratio, idx) => {
              const y = padding.top + graphHeight - ratio * graphHeight;
              return (
                <line
                  key={idx}
                  x1={padding.left}
                  y1={y}
                  x2={padding.left + graphWidth}
                  y2={y}
                  stroke="#e5e7eb"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                  opacity="0.4"
                />
              );
            });
          })()}

          {/* Area Fill with Gradient - Very Light Teal */}
          <path
            d={areaPath}
            fill={`url(#gradient-${title.replace(/\s+/g, '-')})`}
            style={{ opacity: 1 }}
          />

          {/* Smooth Line */}
          <path
            d={smoothPath}
            fill="none"
            stroke="#0d9488"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter={`url(#glow-${title})`}
            style={{ transition: 'all 0.3s ease' }}
          />

          {/* Hover Vertical Line */}
          {hoveredIndex !== null && (
            <line
              x1={points.find(p => p.index === hoveredIndex)?.x || 0}
              y1={padding.top}
              x2={points.find(p => p.index === hoveredIndex)?.x || 0}
              y2={padding.top + graphHeight}
              stroke="#0d9488"
              strokeWidth="2.5"
              strokeDasharray="6 4"
              opacity="0.8"
              style={{ transition: 'all 0.2s ease' }}
            />
          )}

          {/* Data Points with Animation */}
          {points.map((point) => {
            const isHovered = hoveredIndex === point.index;
            return (
              <circle
                key={point.index}
                cx={point.x}
                cy={point.y}
                r={isHovered ? 8 : 5}
                fill={isHovered ? '#0d9488' : '#14b8a6'}
                stroke="white"
                strokeWidth={isHovered ? 4 : 3}
                style={{
                  transition: 'all 0.2s ease',
                  filter: isHovered ? 'drop-shadow(0 0 8px rgba(13, 148, 136, 0.9))' : 'drop-shadow(0 2px 4px rgba(20, 184, 166, 0.3))'
                }}
              />
            );
          })}

          {/* Invisible hover areas */}
          {points.map((point) => (
            <rect
              key={`hover-${point.index}`}
              x={point.x - 20}
              y={padding.top}
              width="40"
              height={graphHeight}
              fill="transparent"
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredIndex(point.index)}
            />
          ))}

          {/* Y-Axis Labels */}
          {(() => {
            // For maxValue 20, show 0, 5, 10, 15, 20; for others show proportional
            const labels = maxValue === 20
              ? [0, 5, 10, 15, 20]
              : [0, 0.25, 0.5, 0.75, 1].map(ratio => Math.round(maxValue * ratio));

            return labels.map((value, idx) => {
              const ratio = maxValue === 20 ? value / 20 : value / maxValue;
              const y = padding.top + graphHeight - ratio * graphHeight;
              return (
                <text
                  key={idx}
                  x={padding.left - 20}
                  y={y + 5}
                  textAnchor="end"
                  className="text-sm fill-neutral-600 font-semibold"
                >
                  {value}
                </text>
              );
            });
          })()}

          {/* X-Axis Labels - Rotated diagonally */}
          {data.map((item, index) => {
            const x = padding.left + (index / (data.length - 1)) * graphWidth;
            // Show all labels for monthly data (12 items), show every 3rd for daily data (31 items)
            const shouldShow = data.length <= 12 || index % Math.ceil(data.length / 10) === 0 || index === data.length - 1;
            return shouldShow ? (
              <text
                key={index}
                x={x}
                y={chartHeight - padding.bottom + 20}
                textAnchor="end"
                className="text-sm fill-neutral-600 font-semibold"
                transform={`rotate(-45 ${x} ${chartHeight - padding.bottom + 20})`}
              >
                {item.date}
              </text>
            ) : null;
          })}

          {/* Axes */}
          <line
            x1={padding.left}
            y1={padding.top}
            x2={padding.left}
            y2={padding.top + graphHeight}
            stroke="#9ca3af"
            strokeWidth="2.5"
          />
          <line
            x1={padding.left}
            y1={padding.top + graphHeight}
            x2={padding.left + graphWidth}
            y2={padding.top + graphHeight}
            stroke="#9ca3af"
            strokeWidth="2.5"
          />
        </svg>

        {/* Tooltip */}
        {hoveredIndex !== null && tooltipPosition && (
          <div
            className="absolute bg-white text-neutral-900 text-sm rounded-lg px-5 py-4 shadow-2xl pointer-events-none z-10 whitespace-nowrap border-2 border-neutral-200"
            style={{
              left: `${tooltipPosition.x}px`,
              top: `${tooltipPosition.y}px`,
              transform: 'translateX(-50%)',
              animation: 'fadeIn 0.2s ease',
            }}
          >
            <div className="font-bold mb-2 text-neutral-900 text-base">{data[hoveredIndex]?.date}</div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-teal-600"></div>
              <span className="text-neutral-700 font-semibold">Orders: <span className="text-teal-600 font-bold">{data[hoveredIndex]?.value}</span></span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
