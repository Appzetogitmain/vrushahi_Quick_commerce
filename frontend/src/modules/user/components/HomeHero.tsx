import { useNavigate } from "react-router-dom";
import { useLayoutEffect, useRef, useState, useEffect, useMemo } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { getTheme } from "../../../utils/themes";
import { useLocation } from "../../../hooks/useLocation";
import { useAuth } from "../../../context/AuthContext";
import { appConfig } from "../../../services/configService";
import { getHeaderCategoriesPublic } from "../../../services/api/headerCategoryService";
import { getIconByName } from "../../../utils/iconLibrary";
import CustomerNotificationBell from "./CustomerNotificationBell";
import logoImg from "@assets/vrumarket-logo/vrumarket-user-logo.png";
gsap.registerPlugin(ScrollTrigger);

interface HomeHeroProps {
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  outOfRange?: boolean;
}

interface Tab {
  id: string;
  label: string;
  icon: React.ReactNode;
  theme?: string; // Add theme to Tab interface
}

const ALL_TAB: Tab = {
  id: "all",
  label: "All",
  icon: (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg">
      <path
        d="M3 9L12 2L21 9V20C21 20.5304 20.7893 21.0391 20.4142 21.4142C20.0391 21.7893 19.5304 22 19 22H5C4.46957 22 3.96086 21.7893 3.58579 21.4142C3.21071 21.0391 3 20.5304 3 20V9Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9 22V12H15V22"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
};

export default function HomeHero({
  activeTab = "all",
  onTabChange,
  outOfRange = false,
}: HomeHeroProps) {
  const [tabs, setTabs] = useState<Tab[]>([ALL_TAB]);

  useEffect(() => {
    const fetchHeaderCategories = async () => {
      try {
        const cats = await getHeaderCategoriesPublic();
        if (cats && cats.length > 0) {
          // Filter out categories with slug 'all' or empty slugs to avoid conflicts
          const mapped = cats
            .filter((c) => c.slug && c.slug !== "all")
            .map((c) => ({
              id: c.slug,
              theme: c.theme || c.slug, // Use theme if available, fallback to slug for legacy data
              label: c.name,
              icon: getIconByName(c.iconName),
            }));
          setTabs([ALL_TAB, ...mapped]);
        }
      } catch (error) {
        console.error("Failed to fetch header categories", error);
      }
    };
    fetchHeaderCategories();
  }, []);
  const navigate = useNavigate();
  const { location: userLocation } = useLocation();
  const { isAuthenticated, user } = useAuth();
  const showNotificationBell = isAuthenticated && user?.userType === "Customer";
  const heroRef = useRef<HTMLDivElement>(null);
  const topSectionRef = useRef<HTMLDivElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const tabsContainerRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [currentSearchIndex, setCurrentSearchIndex] = useState(0);
  const [, setIsSticky] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [indicatorStyle, setIndicatorStyle] = useState({ left: 0, width: 0, top: 0 });
  // The strip repeats its tabs so sideways scrolling never dead-ends; only
  // turned on once the categories actually overflow the row.
  const [loopTabs, setLoopTabs] = useState(false);

  // Pin the search + category bar to the top of the screen while scrolling.
  // CSS `position: sticky` cannot be used here: an ancestor in the app shell
  // uses `overflow-x: hidden`, which makes it a scroll container that never
  // actually scrolls, so sticky never activates. `position: fixed` plus a
  // spacer of the same height keeps the bar visible without shifting content.
  const [isPinned, setIsPinned] = useState(false);
  const [barHeight, setBarHeight] = useState(0);
  const barTopRef = useRef(0);
  const isPinnedRef = useRef(false);

  // Format location display text - only show if user has provided location
  const locationDisplayText = useMemo(() => {
    if (userLocation?.address) {
      // Shorten the address if it's too long for a "small" concise look
      const addr = userLocation.address;
      return addr.length > 20 ? `${addr.substring(0, 20)}...` : addr;
    }
    // Fallback to city, state format if available
    if (userLocation?.city && userLocation?.state) {
      const cityState = `${userLocation.city}, ${userLocation.state}`;
      return cityState.length > 20 ? `${cityState.substring(0, 20)}...` : cityState;
    }
    // Fallback to city only
    if (userLocation?.city) {
      return userLocation.city;
    }
    // No default - return empty string if no location provided
    return "";
  }, [userLocation]);

  // Search suggestions based on the active tab
  const searchSuggestions = useMemo(() => {
    if (activeTab === "all") {
      // Everyday things people actually shop for, rather than the admin's
      // category names (which can be niche, e.g. "bridal wear").
      return [
        "grocery items",
        "dairy products",
        "personal care",
        "fresh vegetables",
        "fruits",
        "snacks & beverages",
        "household essentials",
        "baby care",
      ];
    }

    switch (activeTab) {
      case "wedding":
        return [
          "gift packs",
          "dry fruits",
          "sweets",
          "decorative items",
          "wedding cards",
          "return gifts",
        ];
      case "winter":
        return [
          "woolen clothes",
          "caps",
          "gloves",
          "blankets",
          "heater",
          "winter wear",
        ];
      case "electronics":
        return [
          "chargers",
          "cables",
          "power banks",
          "earphones",
          "phone cases",
          "screen guards",
        ];
      case "beauty":
        return [
          "lipstick",
          "makeup",
          "skincare",
          "kajal",
          "face wash",
          "moisturizer",
        ];
      case "grocery":
        return ["atta", "milk", "dal", "rice", "oil", "vegetables"];
      case "fashion":
        return [
          "clothing",
          "shoes",
          "accessories",
          "watches",
          "bags",
          "jewelry",
        ];
      case "sports":
        return [
          "cricket bat",
          "football",
          "badminton",
          "fitness equipment",
          "sports shoes",
          "gym wear",
        ];
      default: // 'all'
        return ["atta", "milk", "dal", "coke", "bread", "eggs", "rice", "oil"];
    }
  }, [activeTab]);

  useLayoutEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        hero,
        { opacity: 0, y: 20 },
        {
          opacity: 1,
          y: 0,
          duration: 0.6,
          ease: "power2.out",
        },
      );
    }, hero);

    return () => ctx.revert();
  }, []);

  // Animate search suggestions
  useEffect(() => {
    setCurrentSearchIndex(0);
    const interval = setInterval(() => {
      setCurrentSearchIndex((prev) => (prev + 1) % searchSuggestions.length);
    }, 2000);

    return () => clearInterval(interval);
  }, [searchSuggestions.length, activeTab]);

  // Handle scroll to detect when "LOWEST PRICES EVER" section is out of view
  useEffect(() => {
    const handleScroll = () => {
      if (topSectionRef.current && stickyRef.current) {
        // Find the "LOWEST PRICES EVER" section
        const lowestPricesSection = document.querySelector(
          '[data-section="lowest-prices"]',
        );

        if (lowestPricesSection) {
          const sectionBottom =
            lowestPricesSection.getBoundingClientRect().bottom;
          // When the section has scrolled up past the viewport, transition to white
          const progress = Math.min(Math.max(1 - sectionBottom / 200, 0), 1);
          setScrollProgress(progress);
          setIsSticky(sectionBottom <= 100);
        } else {
          // Fallback to original logic if section not found
          const topSectionBottom =
            topSectionRef.current.getBoundingClientRect().bottom;
          const topSectionHeight = topSectionRef.current.offsetHeight;
          const progress = Math.min(
            Math.max(1 - topSectionBottom / topSectionHeight, 0),
            1,
          );
          setScrollProgress(progress);
          setIsSticky(topSectionBottom <= 0);
        }
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll(); // Check initial state

    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Pin / unpin the search + category bar as the top section scrolls away
  useEffect(() => {
    const measure = () => {
      const bar = stickyRef.current;
      if (!bar) return;
      // Only measure the natural position while the bar is still in flow.
      if (!isPinnedRef.current) {
        const rect = bar.getBoundingClientRect();
        barTopRef.current = rect.top + window.scrollY;
        if (rect.height > 0) setBarHeight(rect.height);
      }
    };

    const onScroll = () => {
      if (!stickyRef.current) return;
      const shouldPin = window.scrollY >= barTopRef.current;
      if (shouldPin !== isPinnedRef.current) {
        isPinnedRef.current = shouldPin;
        setIsPinned(shouldPin);
      }
    };

    measure();
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measure);
    // Re-measure shortly after mount, once fonts/images settle the layout.
    const t = setTimeout(measure, 400);

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measure);
      clearTimeout(t);
    };
  }, [locationDisplayText, tabs.length, outOfRange]);

  // Update sliding indicator position when activeTab changes and scroll to active tab
  useEffect(() => {
    const updateIndicator = (shouldScroll = true) => {
      const activeTabButton = tabRefs.current.get(activeTab);
      const container = tabsContainerRef.current;

      if (activeTabButton && container) {
        try {
          // Use offsetLeft for position relative to container (not affected by scroll)
          // This ensures the indicator stays aligned even when container scrolls
          const left = activeTabButton.offsetLeft;
          const width = activeTabButton.offsetWidth;
          // On desktop the strip wraps onto several rows, so the underline has
          // to follow the active tab's row instead of sitting at the bottom.
          const top = activeTabButton.offsetTop + activeTabButton.offsetHeight - 4;

          // Ensure valid values
          if (width > 0) {
            setIndicatorStyle({ left, width, top });
          }

          // Scroll the container to bring the active tab into view (only when tab changes)
          if (shouldScroll) {
            const containerScrollLeft = container.scrollLeft;
            const containerWidth = container.offsetWidth;
            const buttonLeft = left;
            const buttonWidth = width;
            const buttonRight = buttonLeft + buttonWidth;

            // Calculate scroll position to center the button or keep it visible
            const scrollPadding = 20; // Padding from edges
            let targetScrollLeft = containerScrollLeft;

            // If button is on the left side and partially or fully hidden
            if (buttonLeft < containerScrollLeft + scrollPadding) {
              targetScrollLeft = buttonLeft - scrollPadding;
            }
            // If button is on the right side and partially or fully hidden
            else if (
              buttonRight >
              containerScrollLeft + containerWidth - scrollPadding
            ) {
              targetScrollLeft = buttonRight - containerWidth + scrollPadding;
            }

            // Smooth scroll to the target position
            if (targetScrollLeft !== containerScrollLeft) {
              container.scrollTo({
                left: Math.max(0, targetScrollLeft),
                behavior: "smooth",
              });
            }
          }
        } catch (error) {
          console.warn("Error updating indicator:", error);
        }
      }
    };

    // Update immediately with scroll
    updateIndicator(true);

    // Also update after delays to handle any layout shifts and ensure smooth animation
    const timeout1 = setTimeout(() => updateIndicator(true), 50);
    const timeout2 = setTimeout(() => updateIndicator(true), 150);
    const timeout3 = setTimeout(() => updateIndicator(false), 300); // Last update without scroll to avoid conflicts

    return () => {
      clearTimeout(timeout1);
      clearTimeout(timeout2);
      clearTimeout(timeout3);
    };
  }, [activeTab]);

  // Measure whether the category strip overflows; only then is it worth
  // repeating the tabs so the user can keep swiping without hitting an end.
  useEffect(() => {
    const container = tabsContainerRef.current;
    if (!container) return;

    const measureOverflow = () => {
      const singlePassWidth = loopTabs
        ? container.scrollWidth / 2
        : container.scrollWidth;
      setLoopTabs(singlePassWidth > container.clientWidth + 8);
    };

    measureOverflow();
    window.addEventListener("resize", measureOverflow);
    const t = setTimeout(measureOverflow, 400);

    return () => {
      window.removeEventListener("resize", measureOverflow);
      clearTimeout(t);
    };
  }, [tabs.length, loopTabs]);

  // Endless sideways scrolling: the tabs are rendered twice, so when the user
  // passes the end of the first pass we silently jump back by one pass and the
  // list appears to run forever in both directions.
  useEffect(() => {
    const container = tabsContainerRef.current;
    if (!container || !loopTabs) return;

    const handleLoopScroll = () => {
      const half = container.scrollWidth / 2;
      if (half <= 0) return;

      let next: number | null = null;
      if (container.scrollLeft >= half) next = container.scrollLeft - half;
      else if (container.scrollLeft <= 0) next = container.scrollLeft + half;
      if (next === null) return;

      // Jump without animating, otherwise smooth scrolling fights the loop.
      const previousBehavior = container.style.scrollBehavior;
      container.style.scrollBehavior = "auto";
      container.scrollLeft = next;
      container.style.scrollBehavior = previousBehavior;
    };

    container.addEventListener("scroll", handleLoopScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleLoopScroll);
  }, [loopTabs, tabs.length]);

  // Marquee: the strip drifts along on its own so every category comes past
  // without the user having to swipe. It pauses while they interact with it
  // (hover, drag, pick a tab) and picks up again once they stop.
  useEffect(() => {
    const container = tabsContainerRef.current;
    if (!container || !loopTabs) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReducedMotion) return;

    const SPEED = 24; // pixels per second
    const RESUME_DELAY = 2000; // quiet time before drifting again

    let frame = 0;
    let lastTime = 0;
    let paused = false;
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;

    const pause = () => {
      paused = true;
      if (resumeTimer) clearTimeout(resumeTimer);
    };
    const resumeSoon = () => {
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        paused = false;
        lastTime = 0;
      }, RESUME_DELAY);
    };
    const pauseThenResume = () => {
      pause();
      resumeSoon();
    };

    const step = (time: number) => {
      frame = requestAnimationFrame(step);
      if (paused || document.hidden) {
        lastTime = time;
        return;
      }
      if (!lastTime) {
        lastTime = time;
        return;
      }
      const elapsed = time - lastTime;
      lastTime = time;

      // Move without animation so the loop's wrap-around stays invisible.
      const previousBehavior = container.style.scrollBehavior;
      container.style.scrollBehavior = "auto";
      container.scrollLeft += (SPEED * elapsed) / 1000;
      container.style.scrollBehavior = previousBehavior;
    };

    frame = requestAnimationFrame(step);

    container.addEventListener("pointerenter", pause);
    container.addEventListener("pointerleave", resumeSoon);
    container.addEventListener("pointerdown", pause);
    container.addEventListener("pointerup", resumeSoon);
    container.addEventListener("touchstart", pause, { passive: true });
    container.addEventListener("touchend", pauseThenResume, { passive: true });
    container.addEventListener("wheel", pauseThenResume, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      if (resumeTimer) clearTimeout(resumeTimer);
      container.removeEventListener("pointerenter", pause);
      container.removeEventListener("pointerleave", resumeSoon);
      container.removeEventListener("pointerdown", pause);
      container.removeEventListener("pointerup", resumeSoon);
      container.removeEventListener("touchstart", pause);
      container.removeEventListener("touchend", pauseThenResume);
      container.removeEventListener("wheel", pauseThenResume);
    };
  }, [loopTabs, tabs.length]);

  const handleTabClick = (tabId: string) => {
    if (activeTab === tabId) return; // Already active
    onTabChange?.(tabId);
  };

  const activeTabData = tabs.find(t => t.id === activeTab);
  const theme = getTheme(activeTabData?.theme || activeTab || "all");
  const heroGradient = `linear-gradient(to bottom right, ${theme.primary[0]}, ${theme.primary[1]}, ${theme.primary[2]})`;

  // One pass normally, two when the strip loops.
  const tabPasses = loopTabs ? [0, 1] : [0];

  const isHome = activeTab === "all";
  const deliveryTime = appConfig?.estimatedDeliveryTime || "24 minutes";

  return (
    <div ref={heroRef} className="contents">
      {/* Top section - Delivery Info (scrolls away on scroll) */}
      <div
        className="pt-8 md:hidden"
        style={{ background: isHome ? "#cdbae0" : heroGradient }}>
        <div
          ref={topSectionRef}
          className="px-4 md:px-6 lg:px-8 pt-2 md:pt-2 pb-1">
          <div className="flex items-center justify-between gap-2">
            {/* Left: Logo (not clickable) + Delivery Time + clickable Address */}
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="flex flex-row items-center min-w-0 gap-3">
                {/* Logo - purely decorative, not clickable, no hover effect */}
                <div className="flex items-center select-none">
                  <img src={logoImg} alt="Vrushahi" draggable={false} className="h-14 md:h-20 w-auto object-contain flex-shrink-0 pointer-events-none" />
                </div>
                <div className="flex flex-col min-w-0">
                  {/* Delivery timing — or an out-of-range notice when no store serves this location */}
                  {outOfRange ? (
                    <div className={`flex items-center gap-1 ${isHome ? 'text-red-600' : 'text-white'}`}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
                        <path d="M12 2L1 21h22L12 2zm0 14a1 1 0 110 2 1 1 0 010-2zm-1-6h2v5h-2v-5z" fill={isHome ? '#dc2626' : 'currentColor'} />
                      </svg>
                      <span className="text-[12px] md:text-sm font-extrabold leading-tight whitespace-nowrap">
                        Not available in your location
                      </span>
                    </div>
                  ) : (
                    <div className={`flex items-center gap-1 ${isHome ? 'text-black' : 'text-white'}`}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
                        <path d="M13 2L4.5 13.5H11L10 22L19.5 10H13L13 2Z" fill={isHome ? '#000000' : 'currentColor'} />
                      </svg>
                      <span className="text-[13px] md:text-sm font-extrabold leading-tight whitespace-nowrap">
                        Delivery in {deliveryTime}
                      </span>
                    </div>
                  )}
                  {/* Address - the only clickable part */}
                  {locationDisplayText && (
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('openLocationPicker'))}
                      className={`flex items-center gap-0.5 mt-0.5 cursor-pointer hover:opacity-70 transition-opacity text-left ${isHome ? 'text-black/70' : 'text-white/90'}`}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
                        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"
                          fill={isHome ? "rgba(0,0,0,0.55)" : "currentColor"}
                        />
                      </svg>
                      <span className="text-[11px] md:text-xs font-semibold truncate max-w-[150px] md:max-w-[220px]">
                        {locationDisplayText}
                      </span>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0 opacity-70">
                        <path d="M6 9l6 6 6-6" stroke={isHome ? '#000000' : 'currentColor'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Notification Bell */}
            <div className="flex items-center gap-2 flex-shrink-0">
{showNotificationBell && (
                <CustomerNotificationBell
                  className={isHome ? 'bg-black/5 hover:bg-black/10' : 'bg-white/20 hover:bg-white/30'}
                  iconColor={isHome ? "#000000" : "currentColor"}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Sticky section: Search Bar and Category Tabs - Always sticky */}
      {/* Spacer keeps the page from jumping when the bar becomes fixed */}
      {isPinned && (
        <div
          aria-hidden
          style={{ height: `calc(${barHeight}px + 8px + env(safe-area-inset-top, 0px))` }}
        />
      )}
      <div
        ref={stickyRef}
        className={isPinned ? "fixed top-0 left-0 right-0 z-50" : "relative z-50"}
        style={{
          // Keep the header colour consistent while scrolling. Only add a
          // subtle shadow once pinned, so it separates from the content.
          background: isHome ? "#cdbae0" : heroGradient,
          // Breathing room at the very top once the bar is pinned, so the
          // search field does not sit flush against the status bar / screen edge.
          ...(isPinned && {
            paddingTop: "calc(8px + env(safe-area-inset-top, 0px))",
          }),
          ...(scrollProgress >= 0.1 && {
            boxShadow: `0 4px 6px -1px rgba(0, 0, 0, ${scrollProgress * 0.1})`,
            transition: "box-shadow 0.1s ease-out",
          }),
        }}>
        <div className="px-4 md:px-6 lg:px-8 pt-3 md:pt-3 pb-1 md:pb-4">
          {/* Desktop: logo + delivery info + search + bell all on one line */}
          <div className="md:flex md:items-center md:gap-6 md:max-w-7xl md:mx-auto">
          {/* Logo + delivery info (desktop only - mobile shows it in the section above) */}
          <div className="hidden md:flex md:items-center md:gap-3 md:flex-shrink-0 md:min-w-0">
            <div className="flex items-center select-none">
              <img src={logoImg} alt="Vrushahi" draggable={false} className="h-12 lg:h-14 w-auto object-contain flex-shrink-0 pointer-events-none" />
            </div>
            <div className="flex flex-col min-w-0">
              {outOfRange ? (
                <div className={`flex items-center gap-1 ${isHome ? 'text-red-600' : 'text-white'}`}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
                    <path d="M12 2L1 21h22L12 2zm0 14a1 1 0 110 2 1 1 0 010-2zm-1-6h2v5h-2v-5z" fill={isHome ? '#dc2626' : 'currentColor'} />
                  </svg>
                  <span className="text-base lg:text-[17px] font-extrabold leading-tight whitespace-nowrap">
                    Not available in your location
                  </span>
                </div>
              ) : (
                <div className={`flex items-center gap-1 ${isHome ? 'text-black' : 'text-white'}`}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
                    <path d="M13 2L4.5 13.5H11L10 22L19.5 10H13L13 2Z" fill={isHome ? '#000000' : 'currentColor'} />
                  </svg>
                  <span className="text-base lg:text-[17px] font-extrabold leading-tight whitespace-nowrap">
                    Delivery in {deliveryTime}
                  </span>
                </div>
              )}
              {locationDisplayText && (
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('openLocationPicker'))}
                  className={`flex items-center gap-0.5 mt-0.5 cursor-pointer hover:opacity-70 transition-opacity text-left ${isHome ? 'text-black/70' : 'text-white/90'}`}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
                    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"
                      fill={isHome ? "rgba(0,0,0,0.55)" : "currentColor"}
                    />
                  </svg>
                  <span className="text-sm font-semibold truncate max-w-[220px]">
                    {locationDisplayText}
                  </span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0 opacity-70">
                    <path d="M6 9l6 6 6-6" stroke={isHome ? '#000000' : 'currentColor'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              )}
            </div>
          </div>

          {/* Search Bar */}
          <div
            onClick={() => navigate("/search")}
            className={`w-full md:flex-1 md:min-w-0 flex items-center gap-3 cursor-pointer transition-all duration-300 mb-1 md:mb-0 ${
              isHome 
                ? "bg-white rounded-xl shadow-lg px-4 py-2.5 md:px-5 md:py-3 hover:shadow-xl hover:scale-[1.01] md:hover:scale-100" 
                : "bg-white rounded-xl shadow-lg px-3 py-2 md:px-5 md:py-3 hover:shadow-xl"
            }`}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="flex-shrink-0">
              <circle
                cx="11"
                cy="11"
                r="8"
                stroke="#6b7280"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="m21 21-4.35-4.35"
                stroke="#6b7280"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <div className={`flex-1 relative overflow-hidden ${isHome ? 'h-6 md:h-7' : 'h-4 md:h-7'}`}>
              {searchSuggestions.map((suggestion, index) => {
                const isActive = index === currentSearchIndex;
                const prevIndex =
                  (currentSearchIndex - 1 + searchSuggestions.length) %
                  searchSuggestions.length;
                const isPrev = index === prevIndex;

                return (
                  <div
                    key={suggestion}
                    className={`absolute inset-0 flex items-center transition-all duration-500 ${
                      isActive
                        ? "translate-y-0 opacity-100"
                        : isPrev
                          ? "-translate-y-full opacity-0"
                          : "translate-y-full opacity-0"
                    }`}>
                    <span className={`truncate ${isHome ? 'text-[15px] md:text-[17px] md:leading-7 leading-6 text-gray-500 font-normal' : 'text-xs md:text-base text-gray-500'}`}>
                      {isHome ? `Search for ${suggestion}...` : `Search '${suggestion}'`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Actions: notifications, account, cart (desktop only) */}
          <div className={`hidden md:flex md:items-center md:gap-5 lg:gap-7 md:flex-shrink-0 ${isHome ? 'text-black' : 'text-white'}`}>
            <button
              type="button"
              onClick={() => navigate('/categories')}
              className="flex flex-col items-center gap-0.5 hover:opacity-70 transition-opacity"
              title="All categories">
              <span className={`p-2 rounded-full transition-all active:scale-90 ${isHome ? 'bg-black/5 hover:bg-black/10' : 'bg-white/20 hover:bg-white/30'}`}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <rect x="3.75" y="3.75" width="6.5" height="6.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
                  <rect x="13.75" y="3.75" width="6.5" height="6.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
                  <rect x="3.75" y="13.75" width="6.5" height="6.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
                  <rect x="13.75" y="13.75" width="6.5" height="6.5" rx="2" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </span>
              <span className="text-[12px] font-bold leading-none">Categories</span>
            </button>

            {showNotificationBell && (
              <div className="flex flex-col items-center gap-0.5">
                <CustomerNotificationBell
                  className={isHome ? 'bg-black/5 hover:bg-black/10' : 'bg-white/20 hover:bg-white/30'}
                  iconColor={isHome ? "#000000" : "currentColor"}
                />
                <span className="text-[12px] font-bold leading-none">Alerts</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => navigate('/account')}
              className="flex flex-col items-center gap-0.5 hover:opacity-70 transition-opacity"
              title="Account">
              <span className={`p-2 rounded-full transition-all active:scale-90 ${isHome ? 'bg-black/5 hover:bg-black/10' : 'bg-white/20 hover:bg-white/30'}`}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.5" />
                  <circle cx="12" cy="10" r="3.25" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M5.5 19.2a7.2 7.2 0 0 1 13 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </span>
              <span className="text-[12px] font-bold leading-none">{isAuthenticated ? "Account" : "Login"}</span>
            </button>
          </div>
          </div>
        </div>

        {/* Category Tabs */}
        <div
          className="border-b border-neutral-400/40 w-full relative"
          style={{ paddingBottom: 0 }}>
          {/* Mobile: the header actions row is hidden, so the way into the full
              category list sits pinned at the end of the strip. */}
          {loopTabs && (
            <button
              type="button"
              onClick={() => navigate('/categories')}
              aria-label="All categories"
              className="md:hidden absolute right-0 top-0 bottom-0 z-30 pl-6 pr-3 flex items-center"
              style={{
                background: `linear-gradient(to right, transparent, ${isHome ? "#cdbae0" : theme.primary[2]} 40%)`,
              }}>
              <span className="w-9 h-9 rounded-full bg-black/10 flex items-center justify-center text-neutral-900 active:scale-90 transition-transform">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <rect x="3.75" y="3.75" width="6.5" height="6.5" rx="2" stroke="currentColor" strokeWidth="1.8" />
                  <rect x="13.75" y="3.75" width="6.5" height="6.5" rx="2" stroke="currentColor" strokeWidth="1.8" />
                  <rect x="3.75" y="13.75" width="6.5" height="6.5" rx="2" stroke="currentColor" strokeWidth="1.8" />
                  <rect x="13.75" y="13.75" width="6.5" height="6.5" rx="2" stroke="currentColor" strokeWidth="1.8" />
                </svg>
              </span>
            </button>
          )}
          <div
            ref={tabsContainerRef}
            className="relative flex gap-3 md:gap-6 overflow-x-auto scrollbar-hide -mx-4 md:mx-0 px-4 md:px-6 lg:px-8 md:max-w-7xl md:mx-auto scroll-smooth py-1.5"
            data-padding-bottom="md:8px">
            {/* Sliding Indicator */}
            {indicatorStyle.width > 0 && (
              <div
                className="absolute h-1 bg-neutral-900 rounded-t-lg transition-all duration-300 ease-out pointer-events-none"
                style={{
                  left: `${indicatorStyle.left}px`,
                  width: `${indicatorStyle.width}px`,
                  top: `${indicatorStyle.top}px`,
                  transition: "left 0.3s cubic-bezier(0.4, 0, 0.2, 1), width 0.3s cubic-bezier(0.4, 0, 0.2, 1), top 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
                  zIndex: 0,
                }}
              />
            )}

            {tabPasses.map((pass) =>
              tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              const tabColor = isActive ? "text-neutral-900" : "text-neutral-800";

              return (
                <button
                  key={`${tab.id}-${pass}`}
                  aria-hidden={pass > 0}
                  tabIndex={pass > 0 ? -1 : undefined}
                  ref={(el) => {
                    // Only the first pass drives the underline position.
                    if (pass > 0) return;
                    if (el) {
                      tabRefs.current.set(tab.id, el);
                    } else {
                      tabRefs.current.delete(tab.id);
                    }
                  }}
                  onClick={() => handleTabClick(tab.id)}
                  className={`flex-shrink-0 flex flex-col md:flex-row items-center justify-center min-w-[58px] md:min-w-fit px-1 md:px-4 py-1 md:py-1.5 relative ${tabColor} z-10 select-none active:scale-95 transition-transform`}
                  style={{
                    transition: "color 0.3s ease-out, transform 0.1s ease-in-out",
                  }}
                  type="button">
                  <div
                    className={`mb-1 md:mb-0 md:mr-2 w-10 h-10 md:w-auto md:h-auto md:bg-transparent md:rounded-none rounded-2xl flex items-center justify-center ${tabColor} ${
                      isActive
                        ? (isHome ? "bg-black/10" : "bg-white/25")
                        : (isHome ? "bg-black/[0.04]" : "bg-white/10")
                    }`}
                    style={{
                      transition:
                        "color 0.3s ease-out, background 0.3s ease-out, transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
                      transform: isActive ? "scale(1.06)" : "scale(1)",
                    }}>
                    <div className="w-[22px] h-[22px] flex items-center justify-center">
                      {tab.icon}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] md:text-[15px] md:whitespace-nowrap ${isActive ? "font-semibold" : "font-medium"}`}
                    style={{
                      transition: "font-weight 0.3s ease-out",
                    }}>
                    {tab.label}
                  </span>
                </button>
              );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
