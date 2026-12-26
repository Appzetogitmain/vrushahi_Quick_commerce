import { useState, useEffect, useRef } from "react";
import { getImageUrl } from "../../../services/api/uploadService";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { parseBannerLink } from "../../../utils/bannerLink";

interface Banner {
  _id: string;
  title: string;
  image: string;
  link: string;
  order: number;
}

interface HomeBannerCarouselProps {
  banners: Banner[];
}

const HomeBannerCarousel = ({ banners }: HomeBannerCarouselProps) => {
  const [currentSlide, setCurrentSlide] = useState(0);
  const wasDragged = useRef(false);

  useEffect(() => {
    if (banners.length <= 1) return;

    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % banners.length);
    }, 5000);

    return () => clearInterval(timer);
  }, [banners.length]);

  if (!banners || banners.length === 0) return null;

  const banner = banners[currentSlide];
  const link = parseBannerLink(banner.link);
  const picture = (
    <>
      <img
        src={getImageUrl(banner.image)}
        alt={banner.title}
        draggable={false}
        className="w-full h-full object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent pointer-events-none" />
    </>
  );

  return (
    <div className="w-full px-4 md:px-6 lg:px-8 mt-4 md:mt-2">
      <div className="relative overflow-hidden rounded-2xl aspect-[21/9] md:aspect-[3/1] lg:aspect-[4/1] bg-neutral-100">
        <AnimatePresence mode="wait">
          <motion.div
            key={currentSlide}
            initial={{ opacity: 0, x: 100 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -100 }}
            transition={{ duration: 0.5, ease: "easeInOut" }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.2}
            onPointerDownCapture={() => {
              wasDragged.current = false;
            }}
            onDragStart={() => {
              wasDragged.current = true;
            }}
            onClickCapture={(e) => {
              // A swipe only changes the slide, it must not open the link
              if (wasDragged.current) e.preventDefault();
            }}
            onDragEnd={(e, { offset }) => {
              if (offset.x < -50) {
                // Swipe Left - Next Slide
                setCurrentSlide((prev) => (prev + 1) % banners.length);
              } else if (offset.x > 50) {
                // Swipe Right - Previous Slide
                setCurrentSlide((prev) => (prev - 1 + banners.length) % banners.length);
              }
            }}
            className="absolute inset-0 z-0">
            {link?.type === "internal" ? (
              <Link to={link.to} draggable={false} className="block w-full h-full">
                {picture}
              </Link>
            ) : link ? (
              <a href={link.to} draggable={false} className="block w-full h-full">
                {picture}
              </a>
            ) : (
              picture
            )}
          </motion.div>
        </AnimatePresence>

        {/* Navigation Dots */}
        {banners.length > 1 && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2 z-10">
            {banners.map((_, index) => (
              <button
                key={index}
                onClick={() => setCurrentSlide(index)}
                className={`w-2 h-2 rounded-full transition-all duration-300 ${
                  index === currentSlide ? "bg-white w-6" : "bg-white/50"
                }`}
                aria-label={`Go to slide ${index + 1}`}
              />
            ))}
          </div>
        )}

        {/* Navigation Arrows (Desktop Only) */}
        {banners.length > 1 && (
          <>
            <button
              onClick={() =>
                setCurrentSlide(
                  (prev) => (prev - 1 + banners.length) % banners.length,
                )
              }
              className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white hover:bg-white/40 transition-colors z-10 hidden md:flex">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <button
              onClick={() =>
                setCurrentSlide((prev) => (prev + 1) % banners.length)
              }
              className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white hover:bg-white/40 transition-colors z-10 hidden md:flex">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          </>
        )}
      </div>

      {/* Below the picture, because banner pictures usually contain text themselves.
          The row stays when a slide has no title, so the page doesn't jump. */}
      {banners.some((b) => b.title) && (
        <h2 className="mt-2 md:mt-3 min-h-6 md:min-h-8 px-1 text-base md:text-2xl font-bold text-neutral-800 leading-6 md:leading-8 truncate">
          {banner.title}
        </h2>
      )}
    </div>
  );
};

export default HomeBannerCarousel;
