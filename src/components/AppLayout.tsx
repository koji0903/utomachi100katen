"use client";

import { useAuth } from "@/lib/authContext";
import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Sidebar } from "@/components/Sidebar";
import { Menu, Search } from "lucide-react";
import { CommandPalette } from "@/components/CommandPalette";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { getLoginDestination } from "@/lib/navigation";

export default function AppLayout({ children }: { children: React.ReactNode }) {
    const { user, loading } = useAuth();
    const router = useRouter();
    const pathname = usePathname();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [isSearchOpen, setIsSearchOpen] = useState(false);

    // Close drawer on route change
    useEffect(() => {
        setSidebarOpen(false);
    }, [pathname]);

    // Keyboard shortcut to open Command Palette
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setIsSearchOpen(prev => !prev);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    useEffect(() => {
        if (!loading && !user && pathname !== "/login") {
            const { pathname, search, hash } = window.location;
            const params = new URLSearchParams({ next: pathname + search + hash });
            router.replace(`/login?${params}`);
        } else if (!loading && user && pathname === "/login") {
            const params = new URLSearchParams(window.location.search);
            router.replace(getLoginDestination(params.get("next")));
        }
    }, [user, loading, router, pathname]);

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500">
                読み込み中...
            </div>
        );
    }

    // If not logged in & not on login page, render nothing while redirecting
    if (!user && pathname !== "/login") {
        return null;
    }

    // If on login page, just render the login page without the sidebar
    if (pathname === "/login") {
        return <>{children}</>;
    }

    return (
        <div className="flex h-dvh bg-[#f8fafc] overflow-hidden text-slate-900 font-sans print:block print:h-auto print:overflow-visible print:bg-white">
            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:bg-[#1e3a8a] focus:text-white focus:rounded-xl focus:font-bold focus:shadow-lg"
            >
                メインコンテンツへスキップ
            </a>
            <Sidebar 
                isOpen={sidebarOpen} 
                onClose={() => setSidebarOpen(false)} 
                onSearchClick={() => setIsSearchOpen(true)}
            />

            <div className="flex flex-col flex-1 min-w-0 overflow-hidden relative print:block print:overflow-visible">
                {/* Mobile header bar */}
                <header className="lg:hidden print:hidden flex items-center justify-between px-5 h-16 bg-white/80 backdrop-blur-md border-b border-slate-200/60 flex-shrink-0 z-30 sticky top-0">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={() => setSidebarOpen(true)}
                            className="p-2.5 -ml-2 rounded-xl text-slate-600 hover:text-[#1e3a8a] hover:bg-slate-100 transition-all active:scale-95 cursor-pointer"
                            aria-label="メニューを開く"
                        >
                            <Menu className="w-6 h-6" />
                        </button>
                        <span className="text-lg font-black text-[#1e3a8a] tracking-tight">
                            ウトマチ百貨店
                        </span>
                    </div>
                    {/* Mobile Search Button */}
                    <button
                        onClick={() => setIsSearchOpen(true)}
                        className="p-2.5 rounded-xl text-slate-600 hover:text-[#1e3a8a] hover:bg-slate-50 transition-all active:scale-95 cursor-pointer"
                        aria-label="検索を開く"
                    >
                        <Search className="w-5 h-5" />
                    </button>
                </header>

                <main id="main-content" className="flex-1 overflow-y-auto bg-[#f8fafc] print:overflow-visible print:bg-white">
                    <div className="max-w-[1600px] mx-auto min-h-full print:max-w-none print:m-0">
                        <ErrorBoundary key={pathname}>
                            {children}
                        </ErrorBoundary>
                    </div>
                </main>
            </div>

            {/* Global Command Palette Popup */}
            <CommandPalette isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
        </div>
    );
}
