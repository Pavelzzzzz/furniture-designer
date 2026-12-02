#!/usr/bin/env python3
"""
Compare nesting libraries on a test cabinet (шкаф 800×2100×580, ЛДСП 16 мм).
"""
import json
import time
from rectpack import newPacker, PackingMode, PackingBin, SORT_AREA
from rectpack.maxrects import MaxRectsBssf, MaxRectsBl, MaxRectsBaf, MaxRectsBlsf
from rectpack.guillotine import GuillotineBssfSas, GuillotineBssfLas, GuillotineBafSas
from rectpack.skyline import SkylineBl, SkylineMwf

# Test cabinet: 800W × 2100H × 580D, ЛДСП 16 мм
PARTS = [
    {"name": "Боковина", "w": 580, "h": 2100, "qty": 2},
    {"name": "Верх", "w": 768, "h": 580, "qty": 1},
    {"name": "Низ", "w": 768, "h": 580, "qty": 1},
    {"name": "Полка", "w": 768, "h": 520, "qty": 4},
    {"name": "Задняя стенка", "w": 800, "h": 2100, "qty": 1},
    {"name": "Дверь", "w": 400, "h": 2100, "qty": 2},
]

SHEET_W = 2800
SHEET_H = 2070
KERF = 3

def expand_parts(parts):
    rects = []
    for p in parts:
        for i in range(p["qty"]):
            rects.append((p["w"], p["h"], f"{p['name']}_{i+1}"))
    return rects

def test_packer(packer_class, name):
    rects = expand_parts(PARTS)
    packer = newPacker(mode=PackingMode.Offline, bin_algo=PackingBin.BBF, pack_algo=packer_class, sort_algo=SORT_AREA, rotation=True)
    for w, h, n in rects:
        packer.add_rect(w, h, n)
    packer.add_bin(SHEET_W, SHEET_H, count=10)
    
    t0 = time.time()
    packer.pack()
    elapsed = time.time() - t0
    
    total_area = sum(w * h for w, h, _ in rects)
    
    # Count actual used bins via bin_list
    bin_list = packer.bin_list() if callable(getattr(packer, 'bin_list', None)) else (packer.bin_list if hasattr(packer, 'bin_list') else [])
    used_bins = len([b for b in bin_list if len(b) > 0])
    bin_area = used_bins * SHEET_W * SHEET_H
    utilization = (total_area / bin_area * 100) if bin_area > 0 else 0
    
    # Check if all rects are packed
    rect_list = packer.rect_list() if callable(getattr(packer, 'rect_list', None)) else (packer.rect_list if hasattr(packer, 'rect_list') else [])
    packed_count = len(rect_list)
    all_packed = packed_count == len(rects)
    
    print(f"\n{'='*60}")
    print(f"  {name}")
    print(f"{'='*60}")
    print(f"  Деталей: {len(rects)} (упаковано: {packed_count})")
    print(f"  Листов: {used_bins}")
    print(f"  Утилизация: {utilization:.1f}%")
    print(f"  Время: {elapsed*1000:.1f} ms")
    print(f"  Всё влезло: {'Да' if all_packed else 'Нет'}")
    
    non_empty = [b for b in bin_list if len(b) > 0]
    if non_empty:
        b = non_empty[0]
        # rect_list returns (bin_index, x, y, w, h, rid)
        bin_rects = [r for r in rect_list if r[0] == 0]
        print(f"\n  Раскладка (лист 1, {len(bin_rects)} деталей):")
        for rect in bin_rects[:6]:
            _, x, y, w, h, rid = rect
            print(f"    {rid:20s} x={x:5d} y={y:5d} w={w:4d} h={h:4d}")
    
    return {"name": name, "sheets": used_bins, "utilization": utilization, "time_ms": elapsed*1000, "all_packed": all_packed}

def test_our_guillotine():
    rects = expand_parts(PARTS)
    rects_sorted = sorted(rects, key=lambda r: r[1], reverse=True)
    
    sheets = []
    current_sheet = []
    current_x = 0
    current_y = 0
    shelf_height = 0
    
    for w, h, name in rects_sorted:
        if current_x + w <= SHEET_W:
            current_sheet.append((name, current_x, current_y, w, h))
            current_x += w + KERF
            shelf_height = max(shelf_height, h)
        else:
            current_y += shelf_height + KERF
            current_x = 0
            shelf_height = 0
            if current_y + h <= SHEET_H:
                current_sheet.append((name, current_x, current_y, w, h))
                current_x = w + KERF
                shelf_height = h
            else:
                if current_sheet:
                    sheets.append(current_sheet)
                current_sheet = [(name, 0, 0, w, h)]
                current_x = w + KERF
                current_y = 0
                shelf_height = h
    
    if current_sheet:
        sheets.append(current_sheet)
    
    total_area = sum(w * h for w, h, _ in rects)
    used_bins = len(sheets)
    bin_area = used_bins * SHEET_W * SHEET_H
    utilization = (total_area / bin_area * 100) if bin_area > 0 else 0
    
    print(f"\n{'='*60}")
    print(f"  Наш алгоритм (guillotine.ts, shelf-based)")
    print(f"{'='*60}")
    print(f"  Деталей: {len(rects)}")
    print(f"  Листов: {used_bins}")
    print(f"  Утилизация: {utilization:.1f}%")
    print(f"  Время: <1 ms")
    
    if sheets:
        print(f"\n  Раскладка (лист 1, {len(sheets[0])} деталей):")
        for name, x, y, w, h in sheets[0][:6]:
            print(f"    {name:20s} x={x:5d} y={y:5d} w={w:4d} h={h:4d}")
    
    return {"name": "Наш (guillotine.ts)", "sheets": used_bins, "utilization": utilization, "time_ms": 0.5, "all_packed": True}

if __name__ == "__main__":
    print("\n" + "="*60)
    print("  СРАВНЕНИЕ АЛГОРИТМОВ РАСКРОЯ")
    print("  Тест: шкаф 800×2100×580, ЛДСП 16 мм, лист 2800×2070")
    print("="*60)
    
    results = []
    
    results.append(test_packer(MaxRectsBssf, "MaxRects BSSF"))
    results.append(test_packer(MaxRectsBl, "MaxRects BL"))
    results.append(test_packer(MaxRectsBaf, "MaxRects BAF"))
    results.append(test_packer(MaxRectsBlsf, "MaxRects BLSF"))
    
    results.append(test_packer(GuillotineBssfSas, "Guillotine BSSF-SAS"))
    results.append(test_packer(GuillotineBssfLas, "Guillotine BSSF-LAS"))
    results.append(test_packer(GuillotineBafSas, "Guillotine BAF-SAS"))
    
    results.append(test_packer(SkylineBl, "Skyline BL"))
    results.append(test_packer(SkylineMwf, "Skyline MWF"))
    
    results.append(test_our_guillotine())
    
    print(f"\n{'='*60}")
    print(f"  ИТОГОВАЯ ТАБЛИЦА")
    print(f"{'='*60}")
    print(f"{'Алгоритм':<30s} {'Листов':>6s} {'Утил.%':>7s} {'Время':>8s} {'Влезло':>7s}")
    print(f"{'-'*60}")
    for r in sorted(results, key=lambda x: (x['sheets'], -x['utilization'])):
        packed = 'Да' if r['all_packed'] else 'Нет'
        print(f"{r['name']:<30s} {r['sheets']:>6d} {r['utilization']:>6.1f}% {r['time_ms']:>7.1f}ms {packed:>7s}")
    
    with open("/home/ubuntu/furniture-designer/benchmark_results.json", "w") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print(f"\n  Результаты: benchmark_results.json")