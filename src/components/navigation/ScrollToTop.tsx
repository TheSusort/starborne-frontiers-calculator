import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * Starts every newly opened page at its top. Back and forward keep the browser's own scroll
 * restoration, and a link to a section is left to the page that owns it.
 */
export const ScrollToTop: React.FC = () => {
    const { pathname, hash } = useLocation();
    const navigationType = useNavigationType();
    const previousPathRef = useRef(pathname);

    useLayoutEffect(() => {
        if (previousPathRef.current === pathname) return;
        previousPathRef.current = pathname;
        if (navigationType === 'POP' || hash) return;
        // `instant` overrides the page-wide smooth scrolling.
        window.scrollTo({ top: 0, behavior: 'instant' });
    }, [pathname, hash, navigationType]);

    return null;
};
