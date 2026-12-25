"""Fetch read-only reports into a local snapshot. No credentials in the output."""
import json
import os
import re
import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote
from zoneinfo import ZoneInfo

import requests
from google.auth.transport.requests import Request
from google.oauth2 import service_account

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / "build" / "private"
ET = ZoneInfo("America/New_York")
PT = ZoneInfo("America/Los_Angeles")
END = datetime.now(PT).date() - timedelta(days=4)
START = END - timedelta(days=55)
DATES = [str(START + timedelta(days=i)) for i in range(56)]
ADS = "https://googleads.googleapis.com/v24/"
NOTES = []


class ReportError(Exception):
    pass


def connect(scope):
    key = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
    if not key:
        key = (LOCAL / "credential-path.txt").read_text(encoding="utf-8-sig").strip()
    with open(key, encoding="utf-8-sig") as f:
        info = json.load(f)
    if (info.get("type") != "service_account" or
            info.get("token_uri") != "https://oauth2.googleapis.com/token" or
            info.get("universe_domain", "googleapis.com") != "googleapis.com"):
        raise ReportError("需要有效的 Google 服务账号 JSON")
    cred = service_account.Credentials.from_service_account_info(
        info, scopes=["https://www.googleapis.com/auth/" + scope])
    cred.refresh(Request())
    return {"Authorization": "Bearer " + cred.token}


def api(headers, url, body=None):
    for attempt in range(3):
        try:
            r = requests.request("POST" if body is not None else "GET", url, headers=headers,
                                 json=body, timeout=(10, 80), allow_redirects=False)
        except requests.RequestException:
            if attempt == 2:
                raise ReportError("网络连接失败")
        else:
            if r.status_code == 200:
                return r.json()
            if r.status_code not in (429, 500, 502, 503, 504) or attempt == 2:
                code = ""
                try:
                    err = r.json()["error"]
                    code = err.get("status", "")
                    for detail in err.get("details", []):
                        for item in detail.get("errors", []):
                            code += " " + " ".join(item.get("errorCode", {}).values())
                except (ValueError, KeyError, TypeError, AttributeError):
                    pass
                raise ReportError(f"HTTP {r.status_code} " + re.sub("[^A-Z_ ]", "", code)[:100])
        time.sleep(2 ** attempt)


def single(values, label, more=False):
    if len(values) != 1 or more:
        raise ReportError(label + "资源为空或不唯一，请先指定唯一数据源")
    return values[0]


def device(value):
    return {"mobile": "手机", "desktop": "电脑", "tablet": "平板", "connected_tv": "电视",
            "smart tv": "电视"}.get(value.lower(), "其他")


def text(value, fallback="未提供"):
    return str(value).strip() if value and str(value).strip() not in ("", "(not set)", "(other)") else fallback


def product_id(value, platform):
    value = text(value, f"【{platform} 未识别商品】")
    match = re.fullmatch(r"shopify_([a-zA-Z]{2})_(\d+)_(\d+)", value, re.I)
    if match:
        country, product, variant = match.groups()
        return f"shopify_{country.upper()}_{product}_{variant}"
    return value


def pacific(day, hour):
    return datetime.fromisoformat(day).replace(hour=hour, tzinfo=ET).astimezone(PT)


def ga4():
    h = connect("analytics.readonly")
    directory = api(h, "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200")
    prop = single([p["property"] for a in directory.get("accountSummaries", [])
                   for p in a.get("propertySummaries", [])], "GA4 ", directory.get("nextPageToken"))
    if not re.fullmatch(r"properties/\d+", prop):
        raise ReportError("GA4 资源编号异常")
    url = f"https://analyticsdata.googleapis.com/v1beta/{prop}:runReport"
    dims = ["date", "itemId", "itemName", "itemVariant", "deviceCategory"]
    metrics = ["itemsViewed", "itemsAddedToCart", "itemsCheckedOut", "itemsPurchased", "itemRevenue"]
    args = {"dateRanges": [{"startDate": str(START), "endDate": str(END)}],
            "dimensions": [{"name": k} for k in dims], "metrics": [{"name": k} for k in metrics],
            "orderBys": [{"dimension": {"dimensionName": k}} for k in dims], "limit": "100000"}
    site = defaultdict(lambda: [0] * len(metrics))
    products = {}
    offset = 0
    while True:
        result = api(h, url, {**args, "offset": str(offset)})
        meta = result.get("metadata", {})
        if meta.get("currencyCode") != "USD" or meta.get("timeZone") != PT.key:
            raise ReportError("GA4 时区或币种发生变化，请核对")
        if meta.get("subjectToThresholding") or meta.get("dataLossFromOtherRow") or meta.get("samplingMetadatas"):
            NOTES.append("GA4 提示阈值、采样或高基数字段合并，明细可能不完整。")
        rows = result.get("rows", [])
        for row in rows:
            stamp, item, name, variant, dev = [d.get("value", "") for d in row["dimensionValues"]]
            day = datetime.strptime(stamp, "%Y%m%d").date()
            if not START <= day <= END:
                continue
            sku = product_id(item, "GA4")
            products[sku] = (text(name, sku), text(variant, "未标注"))
            sums = site[(str(day), sku, device(dev))]
            for i, v in enumerate(row["metricValues"]):
                sums[i] += float(v["value"])
        offset += len(rows)
        if offset >= result.get("rowCount", 0):
            break
        if not rows or offset >= 1000000:
            raise ReportError("GA4 分页未读完")
    result = [dict(date=d, sku=s, device=v, views=n[0], carts=n[1], checkout=n[2], buys=n[3],
                   sales=round(n[4], 6)) for (d, s, v), n in site.items()]
    print("GA4 rows", len(result), flush=True)
    return result, products


def ads():
    h = connect("adwords")
    if os.getenv("GOOGLE_ADS_DEVELOPER_TOKEN"):
        h["developer-token"] = os.environ["GOOGLE_ADS_DEVELOPER_TOKEN"]
    account = single(api(h, ADS + "customers:listAccessibleCustomers").get("resourceNames", []), "Ads ")
    if not re.fullmatch(r"customers/\d+", account):
        raise ReportError("Ads 资源编号异常")

    def search(query):
        args = {"query": query}
        seen = set()
        while True:
            data = api(h, ADS + account + "/googleAds:search", args)
            yield from data.get("results", [])
            token = data.get("nextPageToken")
            if not token:
                break
            if token in seen or len(seen) >= 100:
                raise ReportError("Ads 分页异常")
            seen.add(token)
            args["pageToken"] = token

    cfg = single(list(search("SELECT customer.currency_code, customer.time_zone, customer.manager "
                             "FROM customer")), "Ads ")["customer"]
    if cfg.get("manager") or cfg.get("currencyCode") != "USD" or cfg.get("timeZone") != ET.key:
        raise ReportError("Ads 账号、时区或币种不符合预期")
    plans = {
        "hour": ("campaign", "segments.hour, segments.device"),
        "ads": ("shopping_performance_view", "segments.device, segments.product_item_id, "
                "segments.product_title, segments.ad_network_type"),
        "region": ("geographic_view", "segments.geo_target_region, geographic_view.location_type"),
        "placement": ("performance_max_placement_view", "performance_max_placement_view.placement"),
        "term": ("search_term_view", "search_term_view.search_term"),
        "age": ("age_range_view", "ad_group_criterion.age_range.type"),
        "gender": ("gender_view", "ad_group_criterion.gender.type"),
    }
    titles = {}

    def fetch(key):
        view, extra = plans[key]
        cols = "metrics.impressions"
        if key != "placement":
            cols += ", metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value"
        until = END + timedelta(days=1) if key == "hour" else END
        where = f"segments.date BETWEEN '{START}' AND '{until}'"
        if key == "region":
            where += " AND geographic_view.location_type = 'LOCATION_OF_PRESENCE'"
        query = f"SELECT segments.date, campaign.id, campaign.name, {extra}, {cols} FROM {view} WHERE {where}"
        out = []
        try:
            for entry in search(query):
                s, m, c = entry["segments"], entry["metrics"], entry["campaign"]
                day = s["date"]
                if key == "hour":
                    local = pacific(day, int(s["hour"]))
                    day = str(local.date())
                    if day not in DATES:
                        continue
                elif day not in DATES:
                    raise ReportError("日期超出报表范围")
                row = dict(date=day, camp=c["name"] + " · " + str(c["id"]), imps=int(m.get("impressions", 0)))
                if key != "placement":
                    row.update(clicks=int(m.get("clicks", 0)), cost=int(m.get("costMicros", 0))/1e6,
                               orders=float(m.get("conversions", 0)), value=float(m.get("conversionsValue", 0)))
                if key in ("hour", "ads"):
                    row["device"] = device(s.get("device", ""))
                if key == "ads":
                    sku = product_id(s.get("productItemId"), "Ads")
                    titles[sku] = text(s.get("productTitle"), sku)
                    row.update(sku=sku, network=text(s.get("adNetworkType")))
                elif key == "hour":
                    row.update(hour=f"{local.hour:02}:00", weekday="周" + "一二三四五六日"[local.weekday()])
                elif key == "region":
                    row["region"] = text(s.get("geoTargetRegion"), "未知地区")
                elif key == "placement":
                    row["placement"] = text(entry["performanceMaxPlacementView"].get("placement"))
                elif key == "term":
                    row["term"] = text(entry["searchTermView"].get("searchTerm"))
                elif key in ("age", "gender"):
                    v = entry["adGroupCriterion"]["ageRange" if key == "age" else "gender"]["type"]
                    row[key] = {"MALE": "男性", "FEMALE": "女性", "UNDETERMINED": "未知",
                                "AGE_RANGE_UNDETERMINED": "未知", "AGE_RANGE_65_UP": "65 岁以上"}.get(
                                    v, v.replace("AGE_RANGE_", "").replace("_", "–"))
                out.append(row)
        except ReportError as e:
            if key in ("ads", "hour"):
                raise
            NOTES.append(f"Ads {key} 查询未完成，已隐藏该表。{e}")
            return key, []
        print("Ads", key, len(out), flush=True)
        return key, out

    with ThreadPoolExecutor(2) as pool:
        reports = dict(pool.map(fetch, plans))
    codes = sorted({r["region"].split("/")[-1] for r in reports["region"]
                    if re.fullmatch(r"geoTargetConstants/\d+", r["region"])})
    regions = {}
    try:
        for pos in range(0, len(codes), 200):
            ids = ",".join(codes[pos:pos+200])
            for result in search("SELECT geo_target_constant.resource_name, geo_target_constant.canonical_name "
                                 f"FROM geo_target_constant WHERE geo_target_constant.id IN ({ids})"):
                g = result["geoTargetConstant"]
                regions[g["resourceName"]] = g["canonicalName"]
    except ReportError:
        NOTES.append("部分地区使用 Google 地区编号显示。")
    for row in reports["region"]:
        row["region"] = regions.get(row["region"], row["region"])
    if any(pacific(d, 1).utcoffset() != pacific(d, 6).utcoffset() for d in DATES):
        NOTES.append("区间包含夏令时切换。美东秋季重复的 01 时无法拆分，两小时合并计入美西前一晚 22 时，日合计不受影响。")
    return reports.pop("ads"), titles, reports


def gsc():
    h = connect("webmasters.readonly")
    base = "https://searchconsole.googleapis.com/webmasters/v3/sites"
    site = single([x["siteUrl"] for x in api(h, base).get("siteEntry", [])
                   if x["permissionLevel"] != "siteUnverifiedUser"], "GSC ")
    url = base + "/" + quote(site, safe="") + "/searchAnalytics/query"
    reports = {}
    for dim in ["date", "query", "page"]:
        rows = []
        for start in range(0, 150000, 25000):
            data = api(h, url, {"startDate": str(START), "endDate": str(END), "type": "web",
                               "dimensions": ["date"] if dim == "date" else ["date", dim],
                               "rowLimit": 25000, "startRow": start, "dataState": "final"})
            block = data.get("rows", [])
            for item in block:
                keys = item["keys"]
                row = dict(date=keys[0], imps=int(item["impressions"]), clicks=int(item["clicks"]),
                           weightedPosition=float(item["position"]) * int(item["impressions"]))
                if dim != "date":
                    row[dim] = keys[1]
                rows.append(row)
            if len(block) < 25000:
                break
        else:
            NOTES.append(f"GSC {dim} 达到本地明细上限，仅展示前 15 万行。")
        reports["organic" if dim == "date" else dim] = rows
        print("GSC", dim, len(rows), flush=True)
    return reports


def main():
    print("Read only:", START, END, flush=True)
    with ThreadPoolExecutor(3) as pool:
        a, b, c = [pool.submit(fn) for fn in (ads, ga4, gsc)]
        products, titles, reports = a.result()
        site, items = b.result()
        reports.update(c.result())
    if not all((site, reports["hour"], reports["organic"])):
        raise ReportError("主要报表为空，保留上一次快照")
    catalog = []
    for sku in sorted(titles.keys() | items.keys()):
        name, variant = items.get(sku, (titles.get(sku, sku), "未标注"))
        match = re.fullmatch(r"shopify_[A-Z]{2}_(\d+)_\d+", sku)
        catalog.append(dict(sku=sku, spu=match.group(1) if match else sku,
                            name=name, color=variant, source="双方" if sku in titles and sku in items
                            else "GA4" if sku in items else "Ads"))
    boundaries = [pacific(str(START+timedelta(days=i)), 0).strftime("%Y-%m-%d %H:%M") for i in range(57)]
    snapshot = dict(version=2, dates=DATES, boundaries=boundaries, generated=datetime.now(timezone.utc).isoformat(),
                    catalog=catalog, site=site, ads=products, reports=reports, notes=sorted(set(NOTES)))
    LOCAL.mkdir(parents=True, exist_ok=True)
    temp = LOCAL / "snapshot.tmp"
    temp.write_text(json.dumps(snapshot, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(LOCAL / "snapshot.json")
    print("IDs: Ads / GA4 / matched", len(titles), len(items), len(titles.keys() & items.keys()))
    for note in snapshot["notes"]:
        print(note)


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        print(str(err) if isinstance(err, ReportError) else type(err).__name__, file=sys.stderr)
        sys.exit(1)
