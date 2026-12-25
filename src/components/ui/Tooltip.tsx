"use client";

import React, { useState, useId, useRef, useEffect } from 'react';
import { HelpCircle } from 'lucide-react';

interface TooltipProps {
    content: React.ReactNode;
    children?: React.ReactNode;
    position?: 'top' | 'bottom' | 'left' | 'right';
    className?: string;
    iconSize?: number;
}

export function Tooltip({ content, children, position = 'top', className = '', iconSize = 16 }: TooltipProps) {
    const [isVisible, setIsVisible] = useState(false);
    const tooltipId = useId();
    const wrapperRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isVisible) return;
        const handleOutside = (e: MouseEvent | TouchEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
                setIsVisible(false);
            }
        };
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsVisible(false);
        };
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('touchstart', handleOutside);
        document.addEventListener('keydown', handleEscape);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('touchstart', handleOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [isVisible]);

    const positionClasses = {
        top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
        bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
        left: 'right-full top-1/2 -translate-y-1/2 mr-2',
        right: 'left-full top-1/2 -translate-y-1/2 ml-2'
    };

    const arrowClasses = {
        top: 'bottom-[-6px] left-1/2 -translate-x-1/2 border-t-slate-800 border-l-transparent border-r-transparent border-b-transparent',
        bottom: 'top-[-6px] left-1/2 -translate-x-1/2 border-b-slate-800 border-l-transparent border-r-transparent border-t-transparent',
        left: 'right-[-6px] top-1/2 -translate-y-1/2 border-l-slate-800 border-t-transparent border-b-transparent border-r-transparent',
        right: 'left-[-6px] top-1/2 -translate-y-1/2 border-r-slate-800 border-t-transparent border-b-transparent border-l-transparent'
    };

    return (
        <div
            ref={wrapperRef}
            className={`relative inline-flex items-center group transition-all duration-200 ${className}`}
            onMouseEnter={() => setIsVisible(true)}
            onMouseLeave={() => setIsVisible(false)}
            onFocus={() => setIsVisible(true)}
            onBlur={(e) => {
                if (!wrapperRef.current?.contains(e.relatedTarget as Node)) {
                    setIsVisible(false);
                }
            }}
        >
            {children || (
                <button
                    type="button"
                    aria-label="補足説明を表示"
                    aria-expanded={isVisible}
                    aria-describedby={isVisible ? tooltipId : undefined}
                    onClick={() => setIsVisible(prev => !prev)}
                    className="p-1 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] rounded-full transition-colors"
                >
                    <HelpCircle size={iconSize} aria-hidden="true" />
                </button>
            )}
            
            {isVisible && (
                <div
                    id={tooltipId}
                    role="tooltip"
                    className={`absolute z-[100] w-max max-w-[min(320px,calc(100vw-2rem))] p-2.5 text-xs font-medium text-white bg-slate-800 rounded-lg shadow-xl animate-in fade-in zoom-in-95 duration-150 ${positionClasses[position]}`}
                >
                    {content}
                    <div className={`absolute w-0 h-0 border-[6px] ${arrowClasses[position]}`} />
                </div>
            )}
        </div>
    );
}
