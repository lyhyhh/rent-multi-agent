"use client";

import React, { useEffect, useRef, useState } from "react";
import { MapPin, Navigation, Star, Wallet, Award, X, AlertCircle } from "lucide-react";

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
  lng?: number;
  lat?: number;
}

// 城市中心坐标（仅用于地图初始中心，不用于标记）
const CITY_CENTERS: Record<string, [number, number]> = {
  "上海": [121.4737, 31.2304],
  "上海张江": [121.6044, 31.2011],
  "北京": [116.4074, 39.9042],
  "北京中关村": [116.3103, 39.9841],
  "深圳": [114.0579, 22.5431],
  "深圳南山": [113.9302, 22.5333],
  "广州": [113.2644, 23.1291],
  "杭州": [120.1551, 30.2741],
  "杭州滨江": [120.2106, 30.2083],
};

function getCityCenter(city: string): [number, number] {
  return CITY_CENTERS[city] || CITY_CENTERS["上海"];
}

/** 从高德 location 字段提取 [lng, lat]，兼容字符串/数组/对象三种格式 */
function parseLocation(loc: any): [number, number] | null {
  if (!loc) return null;
  // 字符串格式: "121.604,31.201"
  if (typeof loc === "string") {
    const parts = loc.split(",");
    if (parts.length >= 2) {
      const lng = parseFloat(parts[0]);
      const lat = parseFloat(parts[1]);
      if (!isNaN(lng) && !isNaN(lat)) return [lng, lat];
    }
    return null;
  }
  // 数组格式: [121.604, 31.201]
  if (Array.isArray(loc) && loc.length >= 2) {
    const lng = Number(loc[0]);
    const lat = Number(loc[1]);
    if (!isNaN(lng) && !isNaN(lat)) return [lng, lat];
    return null;
  }
  // 对象格式: { lng: 121.604, lat: 31.201 } 或 { Lng: ..., Lat: ... }
  if (typeof loc === "object") {
    const lng = Number(loc.lng ?? loc.Lng ?? loc.longitude ?? loc.lngstr);
    const lat = Number(loc.lat ?? loc.Lat ?? loc.latitude ?? loc.latstr);
    if (!isNaN(lng) && !isNaN(lat)) return [lng, lat];
  }
  return null;
}

/** 用高德 Geocoder 地理编码获取真实坐标 */
function geocodeAddress(AMap: any, address: string, city: string): Promise<[number, number] | null> {
  return new Promise((resolve) => {
    const geocoder = new AMap.Geocoder({ city });
    geocoder.getLocation(address, (status: string, result: any) => {
      if (status === "complete" && result.geocodes?.length > 0) {
        const loc = result.geocodes[0].location;
        const coords = parseLocation(loc);
        resolve(coords);
      } else {
        resolve(null);
      }
    });
  });
}

export function MapCompare({ houses, city = "上海" }: { houses: House[]; city?: string }) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const [selected, setSelected] = useState<House | null>(null);
  const [mapReady, setMapReady] = useState(false);
  // 记录哪些小区的坐标是地理编码近似值（非精确坐标）
  const [approximateSet, setApproximateSet] = useState<Set<string>>(new Set());

  // 初始化地图
  useEffect(() => {
    if (!mapRef.current || mapInstance.current) return;

    const key = process.env.NEXT_PUBLIC_AMAP_KEY;
    const securityCode = process.env.NEXT_PUBLIC_AMAP_SECURITY_CODE;

    if (!key) {
      console.warn("AMAP key not found");
      return;
    }

    if (securityCode) {
      (window as any)._AMapSecurityConfig = { securityJsCode: securityCode };
    }

    const script = document.createElement("script");
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${key}&plugin=AMap.Geocoder,AMap.Driving,AMap.Walking`;
    script.async = true;
    script.onload = () => {
      if (!(window as any).AMap) return;
      const AMap = (window as any).AMap;
      const center = getCityCenter(city);

      mapInstance.current = new AMap.Map(mapRef.current, {
        zoom: 14,
        center,
        mapStyle: "amap://styles/whitesmoke",
        viewMode: "2D",
      });

      setMapReady(true);
    };
    document.head.appendChild(script);

    return () => {
      if (mapInstance.current) {
        mapInstance.current.destroy();
        mapInstance.current = null;
      }
    };
  }, []);

  // 房源标记 + 地理编码
  useEffect(() => {
    if (!mapReady || !mapInstance.current || houses.length === 0) return;
    const AMap = (window as any).AMap;
    const map = mapInstance.current;

    // 清除旧标记
    markersRef.current.forEach((m) => map.remove(m));
    markersRef.current = [];
    const newApprox = new Set<string>();

    (async () => {
      const resolvedHouses: Array<{ house: House; lng: number; lat: number; approximate: boolean }> = [];

      for (const h of houses) {
        if (h.lng && h.lat) {
          // 有精确坐标，直接用
          resolvedHouses.push({ house: h, lng: h.lng, lat: h.lat, approximate: false });
        } else {
          // 无坐标 → 用高德地理编码获取真实位置
          const coords = await geocodeAddress(AMap, h.name, city);
          if (coords) {
            resolvedHouses.push({ house: h, lng: coords[0], lat: coords[1], approximate: true });
            newApprox.add(h.name);
          } else {
            // 地理编码也失败 → 用城市中心+偏移作为兜底，至少标记能在地图上显示
            const center = getCityCenter(city);
            const offsetLng = ((h.rank || 1) - 2) * 0.012;
            const offsetLat = ((h.rank || 1) % 2 === 0 ? 1 : -1) * 0.006;
            resolvedHouses.push({ house: h, lng: center[0] + offsetLng, lat: center[1] + offsetLat, approximate: true });
            newApprox.add(h.name);
          }
        }
      }

      setApproximateSet(newApprox);

      // 放置标记
      const rankColors = ["#ef4444", "#f97316", "#eab308"];

      for (const { house: h, lng, lat, approximate } of resolvedHouses) {
        const color = h.rank ? rankColors[(h.rank - 1) % 3] : "#64748b";

        const markerContent = `
          <div style="position:relative;display:flex;flex-direction:column;align-items:center;cursor:pointer;">
            <div style="background:${color};color:#fff;font-size:12px;font-weight:700;padding:4px 10px;border-radius:20px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.2);border:2px solid #fff;">
              ${h.rank ? "TOP" + h.rank : ""} ${h.name}${approximate ? ' ⚠️' : ''}
            </div>
            <div style="width:2px;height:8px;background:${color};margin-top:-1px;"></div>
            <div style="width:12px;height:12px;background:${color};border:2px solid #fff;border-radius:50%;box-shadow:0 2px 6px rgba(0,0,0,0.3);"></div>
          </div>
        `;

        const marker = new AMap.Marker({
          position: [lng, lat],
          content: markerContent,
          offset: new AMap.Pixel(0, -20),
          clickable: true,
        });

        marker.on("click", () => setSelected(h));

        map.add(marker);
        markersRef.current.push(marker);
      }

      // 自动调整视野
      if (markersRef.current.length > 0) {
        map.setFitView(markersRef.current, false, [60, 60, 60, 60]);
      }
    })();
  }, [mapReady, houses, city]);

  const rankColors = ["#ef4444", "#f97316", "#eab308"];

  return (
    <div className="relative w-full h-full">
      {/* 地图容器 */}
      <div ref={mapRef} className="w-full h-full min-h-[400px]" />

      {/* 空状态 */}
      {houses.length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 backdrop-blur-sm">
          <div className="text-5xl mb-3">🗺️</div>
          <p className="text-sm font-medium text-[#6a6a6a]">AI 分析完成后</p>
          <p className="text-sm text-[#6a6a6a]">地图上展示 TOP3 房源位置对比</p>
        </div>
      )}

      {/* 位置精度提示 */}
      {houses.length > 0 && approximateSet.size > 0 && (
        <div className="absolute top-3 right-3 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 max-w-[200px] z-10">
          <div className="flex items-start gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
            <p className="text-[10px] text-amber-700 leading-tight">
              带 ⚠️ 标记的房源位置经地理编码近似定位，仅供参考
            </p>
          </div>
        </div>
      )}

      {/* 左上角对比浮窗 */}
      {houses.length > 0 && (
        <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-sm rounded-xl shadow-lg border border-gray-100 p-3 max-w-[280px] z-10">
          <div className="flex items-center gap-1.5 mb-2">
            <Navigation className="w-3.5 h-3.5 text-[#1e40af]" />
            <span className="text-xs font-bold text-[#222222]">房源对比</span>
            <span className="text-[10px] text-gray-400 ml-auto">{houses.length}套</span>
          </div>
          <div className="space-y-1.5">
            {houses.map((h, i) => (
              <div
                key={`${i}-${h.rank || "?"}-${h.name}`}
                onClick={() => setSelected(h)}
                className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 cursor-pointer transition-colors"
              >
                <div
                  className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[10px] font-bold shrink-0"
                  style={{ backgroundColor: h.rank ? rankColors[(h.rank - 1) % 3] : "#64748b" }}
                >
                  {h.rank || "?"}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-[#222222] truncate">
                    {h.name}
                    {approximateSet.has(h.name) && <span className="text-amber-500 ml-0.5" title="位置近似">⚠</span>}
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-[#6a6a6a]">
                    {h.price && <span>{h.price}</span>}
                    {h.commute && <span>· {h.commute}</span>}
                  </div>
                </div>
                {h.totalScore != null && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Award className="w-3 h-3 text-[#f59e0b]" />
                    <span className="text-xs font-bold text-[#222222]">{h.totalScore}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 详情弹窗 */}
      {selected && (
        <div className="absolute bottom-3 left-3 right-3 bg-white/95 backdrop-blur-sm rounded-xl shadow-lg border border-gray-100 p-4 z-20">
          <div className="flex items-start justify-between mb-2">
            <div className="flex items-center gap-2">
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold"
                style={{ backgroundColor: selected.rank ? rankColors[(selected.rank - 1) % 3] : "#64748b" }}
              >
                {selected.rank || "?"}
              </div>
              <h3 className="text-sm font-bold text-[#222222]">{selected.name}</h3>
              {selected.totalScore != null && (
                <div className="flex items-center gap-0.5">
                  <Award className="w-3.5 h-3.5 text-[#f59e0b]" />
                  <span className="text-sm font-bold text-[#222222]">{selected.totalScore}分</span>
                </div>
              )}
            </div>
            <button onClick={() => setSelected(null)} className="text-gray-400 hover:text-gray-600 p-1">
              <X className="w-4 h-4" />
            </button>
          </div>

          {approximateSet.has(selected.name) && (
            <div className="mb-2 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
              <AlertCircle className="w-3 h-3 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-[10px] text-amber-700">
                该房源位置经地理编码近似定位，实际位置可能有所偏差，请以实地看房为准。
              </p>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 mb-2">
            {selected.price && (
              <div className="bg-blue-50 rounded-lg p-2 text-center">
                <Wallet className="w-3 h-3 text-[#1e40af] mx-auto mb-0.5" />
                <div className="text-[10px] text-gray-500">月租</div>
                <div className="text-xs font-bold text-[#222222]">{selected.price}</div>
              </div>
            )}
            {selected.commute && (
              <div className="bg-green-50 rounded-lg p-2 text-center">
                <Navigation className="w-3 h-3 text-green-600 mx-auto mb-0.5" />
                <div className="text-[10px] text-gray-500">通勤</div>
                <div className="text-xs font-bold text-[#222222]">{selected.commute}</div>
              </div>
            )}
            {selected.rating && (
              <div className="bg-amber-50 rounded-lg p-2 text-center">
                <Star className="w-3 h-3 text-amber-500 mx-auto mb-0.5" />
                <div className="text-[10px] text-gray-500">口碑</div>
                <div className="text-xs font-bold text-[#222222]">{selected.rating}/5.0</div>
              </div>
            )}
          </div>

          {selected.scores && (
            <div className="space-y-1 mb-2">
              {[
                { key: "price_score", label: "价格", color: "bg-[#1e40af]" },
                { key: "commute_score", label: "通勤", color: "bg-green-500" },
                { key: "review_score", label: "口碑", color: "bg-amber-500" },
                { key: "facilities_score", label: "配套", color: "bg-[#1e40af]" },
                { key: "age_score", label: "房龄", color: "bg-green-500" },
                { key: "extra_score", label: "加分", color: "bg-amber-500" },
              ].map((bar) => {
                const val = (selected.scores as any)?.[bar.key] ?? 0;
                return (
                  <div key={bar.key} className="flex items-center gap-2 text-[10px]">
                    <span className="w-7 text-right text-gray-500 shrink-0">{bar.label}</span>
                    <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${bar.color}`} style={{ width: `${Math.min(100, val)}%` }} />
                    </div>
                    <span className="w-6 font-mono font-medium text-[#222222] text-right">{val}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {selected.pros && (
              <div className="bg-green-50 border border-green-100 rounded-lg p-2 text-[10px]">
                <span className="text-green-700 font-medium">✅ 优点</span>
                <p className="text-green-600 mt-0.5">{selected.pros}</p>
              </div>
            )}
            {selected.cons && (
              <div className="bg-orange-50 border border-orange-100 rounded-lg p-2 text-[10px]">
                <span className="text-orange-700 font-medium">⚠️ 缺点</span>
                <p className="text-orange-600 mt-0.5">{selected.cons}</p>
              </div>
            )}
          </div>
          {selected.warning && (
            <div className="mt-2 bg-red-50 border border-red-200 rounded-lg p-2 text-[10px] text-red-600 flex items-start gap-1">
              <span className="font-medium">🔴 风险</span>
              <span>{selected.warning}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
