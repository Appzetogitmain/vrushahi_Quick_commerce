import Chart from 'react-apexcharts';
import { ApexOptions } from 'apexcharts';

interface OrderChartProps {
  title: string;
  data: { date: string; value: number }[];
  maxValue: number;
  height?: number;
}

export default function OrderChart({ title, data, maxValue, height = 400 }: OrderChartProps) {
  // Extract categories (dates) and series data (values)
  // There is no room for every day of a month, so only every 5th day gets a label
  // (01, 06, ... 31). Full month names are shortened to "Jan", "Feb", ...
  // The tooltip still shows the full date of every point.
  const isDaily = data.length > 12;
  const categories = data.map((item, index) => {
    if (isDaily) return index % 5 === 0 ? item.date : '';
    return item.date.slice(0, 3);
  });
  const seriesData = data.map(item => item.value);

  const options: ApexOptions = {
    chart: {
      type: 'area',
      height: height,
      toolbar: {
        show: false,
      },
      zoom: {
        enabled: false,
      },
      fontFamily: 'Inter, sans-serif',
    },
    colors: ['#a855f7'], // Purple theme
    fill: {
      type: 'gradient',
      gradient: {
        shadeIntensity: 1,
        opacityFrom: 0.4,
        opacityTo: 0.05,
        stops: [0, 90, 100],
      },
    },
    dataLabels: {
      enabled: false,
    },
    stroke: {
      curve: 'smooth',
      width: 3,
    },
    xaxis: {
      categories: categories,
      labels: {
        rotate: 0,
        hideOverlappingLabels: false,
        style: {
          colors: '#6b7280',
          fontSize: '12px',
        },
      },
      axisBorder: {
        show: false,
      },
      axisTicks: {
        show: false,
      },
      tooltip: {
        enabled: false,
      },
    },
      yaxis: {
      labels: {
        style: {
          colors: '#6b7280',
          fontSize: '12px',
        },
        formatter: (value) => value.toFixed(0),
      },
      // Dynamically calculate max to prevent clipping if data exceeds maxValue
      max: Math.max(maxValue, ...seriesData, 1),
    },
    grid: {
      show: true,
      borderColor: '#f3f4f6',
      strokeDashArray: 4,
      padding: {
        top: 0,
        right: 24, // room for the last date label
        bottom: 0,
        left: 20,
      },
    },
    tooltip: {
      theme: 'light',
      x: {
        formatter: (_value, opts) => data[opts?.dataPointIndex]?.date ?? '',
      },
      y: {
        formatter: function (val) {
          return val.toString();
        },
      },
      marker: {
        show: true,
      },
    },
    // Smaller labels on phones, so they don't touch each other
    responsive: [
      {
        breakpoint: 640,
        options: { xaxis: { labels: { style: { fontSize: '9px' } } } },
      },
    ],
    markers: {
      size: 0,
      hover: {
        size: 6,
      },
    },
  };

  const series = [
    {
      name: 'Orders',
      data: seriesData,
    },
  ];

  return (
    <div className="bg-white rounded-xl shadow-lg border border-neutral-200 p-4 hover:shadow-xl transition-shadow duration-300">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xl font-bold text-neutral-900">{title}</h3>
      </div>
      <div className="w-full">
        <Chart options={options} series={series} type="area" height={height} />
      </div>
    </div>
  );
}


