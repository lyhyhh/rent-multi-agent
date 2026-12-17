"use client";
import React from "react";
import { Bot, Home, Map, ShieldCheck } from "lucide-react";

interface TabBarProps {
  active: string;
  onChange: (tab: string) => void;
  badges?: Record<string, number>;
}

const TABS = [
  { id: "agent", label: "Agent", icon: Bot },
  { id: "houses", label: "房源", icon: Home },
  { id: "map", label: "地图", icon: Map },
  { id: "contract", label: "合同", icon: ShieldCheck },
];

export function TabBar({ active, onChange, badges }: TabBarProps) {
  return (
    <div className="flex border-b border-gray-200 bg-white shrink-0">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = active === tab.id;
        const badge = badges?.[tab.id];
        return (
          <button
            key={tab.id}
            onClick={() => onChange(tab.id)}
            className={`relative flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium transition-all duration-200 ${
              isActive
                ? "text-[#1e40af] border-b-2 border-[#1e40af]"
                : "text-[#6a6a6a] hover:text-[#222222] hover:bg-gray-50"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {tab.label}
            {badge !== undefined && badge > 0 && (
              <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] rounded-full w-4 h-4 flex items-center justify-center">
                {badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
