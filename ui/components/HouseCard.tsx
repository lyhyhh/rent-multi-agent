"use client";
import React from "react";
import { Home, Navigation, Star, AlertTriangle, Wallet, ThumbsUp, ThumbsDown, Award } from "lucide-react";

interface House {
  name: string;
  rank?: number;
  totalScore?: number;
  price?: string;
  firstMonth?: string;
  commute?: string;
  rating?: string;
  pros?: string;
  cons?: string;
  warning?: string;
  scores?: Record<string, number>;
}

const SCORE_BARS = [
  { key: "price_score", label: "价格", color: "bg-[#1e40af]" },
  { key: "commute_score", label: "通勤", color: "bg-[#27ae60]" },
  { key: "review_score", label: "口碑", color: "bg-[#f59e0b]" },
  { key: "facilities_score", label: "配套", color: "bg-[#1e40af]" },
  { key: "age_score", label: "房龄", color: "bg-[#27ae60]" },
  { key: "extra_score", label: "加分", color: "bg-[#f59e0b]" },
];

export function HouseCard({ house, rank }: { house: House; rank?: number }) {
  const rankColors = ["#1e40af", "#27ae60", "#f59e0b"];
  const badgeColor = rank ? rankColors[(rank - 1) % 3] : "#8c8c8c";

  return (
    <div className="bg-white rounded-[12px] shadow-card transition-all duration-300 overflow-hidden">
      {/* Header */}
      <div className="px-4 pt-4 pb-2 flex items-center gap-3">
        {rank && (
          <div className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-white text-sm font-bold"
            style={{ backgroundColor: badgeColor }}>
            {rank}
          </div>
        )}
        <div className="flex-1 min-w-0 flex items-center gap-2">
          <Home className="h-4 w-4 text-[#1e40af] shrink-0" />
          <h3 className="text-base font-semibold text-[#222222] truncate">{house.name}</h3>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {house.totalScore != null && (
            <div className="flex items-center gap-1">
              <Award className="h-4 w-4 text-[#f59e0b]" />
              <span className="text-lg font-bold text-[#222222]">{house.totalScore}</span>
              <span className="text-xs text-[#6a6a6a]">分</span>
            </div>
          )}
          {house.rating && (
            <div className="flex items-center gap-1 text-[#f59e0b] text-sm">
              <Star className="h-4 w-4 fill-current" />
              <span className="font-semibold">{house.rating}</span>
            </div>
          )}
        </div>
      </div>

      <div className="px-4 pb-4 space-y-3">
        {/* 6-dimension scoring bars */}
        {house.scores && (
          <div className="space-y-1.5">
            {SCORE_BARS.map((bar) => {
              const val = (house.scores as any)?.[bar.key] ?? 0;
              return (
                <div key={bar.key} className="flex items-center gap-2 text-xs">
                  <span className="w-8 text-right text-[#6a6a6a] shrink-0">{bar.label}</span>
                  <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all duration-500 ${bar.color}`}
                      style={{ width: `${Math.min(100, val)}%` }} />
                  </div>
                  <span className="w-7 font-mono font-medium text-[#222222] shrink-0 text-right">{val}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Price + Commute */}
        <div className="flex items-center gap-4 text-sm">
          {house.price && (
            <span className="flex items-center gap-1 font-semibold text-[#222222]">
              <Wallet className="h-4 w-4 text-[#27ae60]" />
              {house.price}/月
            </span>
          )}
          {house.firstMonth && <span className="text-xs text-[#6a6a6a]">{house.firstMonth}</span>}
          {house.commute && (
            <span className="flex items-center gap-1 text-[#222222] ml-auto">
              <Navigation className="h-4 w-4 text-[#1e40af]" />
              {house.commute}
            </span>
          )}
        </div>

        {/* Pros/Cons */}
        {(house.pros || house.cons) && (
          <div className="grid grid-cols-2 gap-2">
            {house.pros && (
              <div className="bg-green-50 border border-green-100 rounded-lg p-2 text-xs">
                <span className="flex items-center gap-1 text-green-700 font-medium mb-1">
                  <ThumbsUp className="h-3 w-3" /> 优点
                </span>
                <span className="text-green-600">{house.pros}</span>
              </div>
            )}
            {house.cons && (
              <div className="bg-orange-50 border border-orange-100 rounded-lg p-2 text-xs">
                <span className="flex items-center gap-1 text-orange-700 font-medium mb-1">
                  <ThumbsDown className="h-3 w-3" /> 缺点
                </span>
                <span className="text-orange-600">{house.cons}</span>
              </div>
            )}
          </div>
        )}

        {/* Warning */}
        {house.warning && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-2 text-xs flex items-start gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-red-500 shrink-0 mt-0.5" />
            <span className="text-red-700">{house.warning}</span>
          </div>
        )}
      </div>
    </div>
  );
}
