"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Package, LayoutDashboard, ShoppingCart, Users, Settings, Tag, LogOut, Store, Truck, BarChart3, CreditCard, BarChart2, X, FileText, CloudSun, Archive, BookOpen, AlertCircle, Trash2, Building2, Mail, Sparkles, Printer, Receipt, Search, Clock, Coins, FileSpreadsheet } from "lucide-react";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/lib/authContext";
import { CURRENT_VERSION } from "@/lib/version";
import { confirmDialog } from "@/lib/confirmDialog";

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
  onSearchClick?: () => void;
}

export function Sidebar({ isOpen = true, onClose, onSearchClick }: SidebarProps) {
  const pathname = usePathname();

  const groups = [
    {
      label: "日常業務（売上・請求）",
      items: [
        { name: "ダッシュボード", href: "/", icon: LayoutDashboard },
        { name: "売上・受注入力", href: "/sales", icon: BarChart3 },
        { name: "請求・納品・帳票", href: "/documents", icon: FileText },
        { name: "業務日報・店舗補充", href: "/reports", icon: BookOpen },
        { name: "課題・ToDo管理", href: "/todo", icon: AlertCircle },
      ]
    },
    {
      label: "在庫・仕入・支払",
      items: [
        { name: "在庫・製造・配置", href: "/inventory", icon: Archive },
        { name: "仕入・発注管理", href: "/purchases", icon: Truck },
        { name: "支払管理（買掛）", href: "/payments", icon: CreditCard },
        { name: "商品マスタ管理", href: "/products", icon: Package },
        { name: "決算在庫レポート", href: "/inventory/fiscal-report", icon: FileSpreadsheet },
      ]
    },
    {
      label: "経営分析・経費・会計",
      items: [
        { name: "経営分析・事業報告", href: "/analytics", icon: BarChart2 },
        { name: "支出・経費管理", href: "/expenses", icon: Receipt },
        { name: "月次固定費管理", href: "/fixed-costs", icon: Coins },
        { name: "注文別MQ・送料調整", href: "/orders", icon: ShoppingCart },
        { name: "製造工数記録", href: "/work-logs", icon: Clock },
      ]
    },
    {
      label: "取引先・マスタ・保管",
      items: [
        { name: "販売店舗・事業者", href: "/retail-stores", icon: Store },
        { name: "仕入先マスタ", href: "/suppliers", icon: Users },
        { name: "スポット宛先", href: "/spot-recipients", icon: Building2 },
        { name: "ブランド管理", href: "/brands", icon: Tag },
        { name: "スキャン書類保管", href: "/print-archive", icon: Printer },
      ]
    },
    {
      label: "システム設定・サポート",
      items: [
        { name: "自動レポート設定", href: "/settings/reports", icon: Mail },
        { name: "管理設定", href: "/settings", icon: Settings },
        { name: "業務フロー・マニュアル", href: "/guidelines", icon: BookOpen },
        { name: "アップデート・機能一覧", href: "/updates", icon: Sparkles },
      ]
    }
  ];

  const router = useRouter();
  const { logout } = useAuth();

  useEffect(() => {
    if (!isOpen || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const handleLogout = async () => {
    if (await confirmDialog("ログアウトしてもよろしいですか？", { confirmLabel: "ログアウト" })) {
      try {
        await logout();
        router.replace("/login");
      } catch (error) {
        console.error("Logout failed:", error);
      }
    }
  };

  const handleNavClick = () => {
    // Close drawer on mobile after navigation
    onClose?.();
  };

  const sidebarContent = (
    <div className="flex h-full w-72 flex-col border-r border-slate-200/60 bg-white shadow-[1px_0_0_0_rgba(0,0,0,0.02)]">
      <div className="flex h-20 items-center justify-between px-8 border-b border-slate-100 shrink-0">
        <span className="text-xl font-black text-[#1e3a8a] tracking-tighter flex items-center gap-2">
          <div className="w-8 h-8 bg-[#1e3a8a] rounded-lg flex items-center justify-center text-white shadow-lg shadow-blue-500/20">
            <Store className="w-5 h-5" />
          </div>
          ウトマチ百貨店
        </span>
        {/* Close button — mobile only */}
        {onClose && (
          <button
            onClick={onClose}
            className="lg:hidden p-2 rounded-xl text-slate-400 hover:text-[#1e3a8a] hover:bg-slate-50 transition-all border border-transparent hover:border-slate-200 active:scale-95"
            aria-label="メニューを閉じる"
          >
            <X className="w-6 h-6" />
          </button>
        )}
      </div>
      <div className="px-6 pt-4 shrink-0">
        <button
          onClick={onSearchClick}
          className="w-full flex items-center justify-between px-4 py-3.5 bg-slate-50 border border-slate-100 hover:border-slate-200/80 text-slate-400 hover:text-slate-600 rounded-2xl text-xs font-bold transition-all text-left shadow-sm group hover:scale-[1.02] cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Search className="w-4 h-4 text-slate-400 group-hover:text-[#1e3a8a] transition-colors" />
            機能・データ検索...
          </span>
          <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[9px] font-black text-slate-400 shadow-sm">
            ⌘K
          </kbd>
        </button>
      </div>
      <div className="flex-1 overflow-y-auto py-6 px-4 space-y-6 scrollbar-hide">
        {groups.map((group) => (
          <div key={group.label}>
            <h2 className="px-4 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 mb-3">{group.label}</h2>
            <nav className="space-y-1">
              {group.items.map((item) => {
                const isActive = pathname === item.href ||
                  (item.href !== "/" && pathname.startsWith(item.href + "/") &&
                    !groups.some(group => group.items.some(link => link.href.length > item.href.length &&
                      (pathname === link.href || pathname.startsWith(link.href + "/")))));
                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    onClick={handleNavClick}
                    className={`group flex items-center px-4 py-3 text-sm font-bold rounded-xl transition-all duration-200 ${isActive
                      ? "bg-[#1e3a8a] text-white shadow-md shadow-blue-900/10 translate-x-1"
                      : "text-slate-500 hover:bg-slate-50 hover:text-slate-900 hover:translate-x-1"
                      }`}
                  >
                    <item.icon
                      className={`flex-shrink-0 mr-3.5 h-5 w-5 transition-colors ${isActive ? "text-white" : "text-slate-400 group-hover:text-[#1e3a8a]"
                        }`}
                      aria-hidden="true"
                    />
                    {item.name}
                  </Link>
                );
              })}
            </nav>
          </div>
        ))}
      </div>
      <div className="p-4 border-t border-slate-100">
        <button
          onClick={handleLogout}
          className="flex items-center w-full px-4 py-3 text-sm font-bold text-slate-500 rounded-xl hover:bg-red-50 hover:text-red-600 transition-all border border-transparent hover:border-red-100 group"
        >
          <LogOut className="flex-shrink-0 mr-3.5 h-5 w-5 text-slate-400 group-hover:text-red-500" aria-hidden="true" />
          ログアウト
        </button>
      </div>
      <div className="pb-6 px-6 text-[10px] font-bold text-slate-300 tracking-widest text-center uppercase flex flex-col items-center gap-1">
        <Link href="/updates" className="hover:text-[#1e3a8a] transition-colors cursor-pointer">
          {CURRENT_VERSION}
        </Link>
        <span>© {new Date().getFullYear()} ウトマチ平台 / UTOMACHI Platform</span>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop: permanent sidebar */}
      <div className="hidden lg:flex h-full flex-shrink-0 print:hidden">
        {sidebarContent}
      </div>

      {/* Mobile: slide-over drawer */}
      {/* Backdrop */}
      <div
        className={`lg:hidden print:hidden fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-sm transition-opacity duration-300 ease-in-out ${isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}
        onClick={onClose}
        aria-hidden="true"
      />
      {/* Drawer panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ナビゲーションメニュー"
        inert={!isOpen}
        className={`lg:hidden print:hidden fixed inset-y-0 left-0 z-[70] flex flex-col transition-transform duration-500 cubic-bezier(0.4, 0, 0.2, 1) ${isOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        {sidebarContent}
      </div>
    </>
  );
}
