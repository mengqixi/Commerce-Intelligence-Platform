"""Check a Shopify app with read-only queries. Never print tokens or business records."""
import getpass
import re
import sys
from datetime import datetime, timedelta, timezone

import requests


CHECKS = {
    '店铺实际授权': 'currentAppInstallation { accessScopes { handle } }',
    '店铺': 'shop { currencyCode ianaTimezone }',
    '商品规格': 'productVariants(first: 1) { nodes { sku price product { id title } } }',
    '库存': 'inventoryItems(first: 1) { nodes { tracked inventoryLevels(first: 1) { nodes { quantities(names: ["available"]) { quantity } } } } }',
    '订单计数': 'ordersCount { count }',
    '订单明细': 'orders(first: 1, sortKey: CREATED_AT, reverse: true) { nodes { createdAt currentTotalPriceSet { shopMoney { amount currencyCode } } lineItems(first: 1) { nodes { sku quantity } } } }',
    '历史订单': 'orders(first: 1, sortKey: CREATED_AT, query: "created_at:<{cutoff}") { nodes { createdAt } }',
    '销售分析': 'shopifyqlQuery(query: "FROM sales SHOW orders, net_sales, total_sales GROUP BY day SINCE -7d UNTIL yesterday") { parseErrors tableData { columns { name } rows } }',
    '历史销售汇总': 'shopifyqlQuery(query: "FROM sales SHOW orders, net_sales, total_sales GROUP BY day SINCE -90d UNTIL -62d") { parseErrors tableData { columns { name } rows } }',
    'SKU 销售': 'shopifyqlQuery(query: "FROM sales SHOW net_items_sold, net_sales GROUP BY product_variant_sku SINCE -28d UNTIL yesterday LIMIT 10") { parseErrors tableData { columns { name } rows } }',
}


def check():
    domain = input('原始店铺域名（*.myshopify.com） ').strip().lower()
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com', domain):
        raise ValueError('请使用 Shopify 原始域名')
    if not sys.stdin.isatty():
        raise ValueError('请从交互式终端运行，避免在日志中记录凭据')
    base = f'https://{domain}/admin/'
    auth = requests.post(base + 'oauth/access_token', data={
        'grant_type': 'client_credentials', 'client_id': getpass.getpass('Client ID '),
        'client_secret': getpass.getpass('Client secret '),
    }, timeout=25, allow_redirects=False)
    if auth.status_code != 200:
        code = 'app_not_installed' if 'app_not_installed' in auth.text else '请核对应用配置'
        print('授权失败', auth.status_code, code)
        return 1
    grant = auth.json()
    print('授权成功')
    allowed = {scope.strip() for scope in grant['scope'].split(',')}
    for scope in ['read_products', 'read_inventory', 'read_orders', 'read_reports', 'read_all_orders']:
        print(scope, '已授权' if scope in allowed else '未列出')
    failed = False
    cutoff = (datetime.now(timezone.utc) - timedelta(days=61)).date().isoformat()
    for name, selection in CHECKS.items():
        selection = selection.replace('{cutoff}', cutoff)
        result = requests.post(base + 'api/2026-10/graphql.json', json={'query': '{' + selection + '}'},
                               headers={'X-Shopify-Access-Token': grant['access_token']},
                               timeout=30, allow_redirects=False)
        if result.status_code != 200:
            print(name, 'HTTP', result.status_code)
            failed = True
            continue
        output = result.json()
        errors = output.get('errors', [])
        data = output.get('data') or {}
        if errors or not data or not all(data.values()):
            failed = True
            reason = '查询未通过'
            for err in errors:
                message = err.get('message', '')
                if 'Level 2' in message:
                    reason = '需要 Level 2 客户数据访问权限'
                elif 'not approved to access the Order object' in message:
                    reason = 'Order 对象尚未获批'
                elif err.get('extensions', {}).get('code') == 'ACCESS_DENIED':
                    reason = '权限不足'
            print(name, reason)
        elif data.get('shopifyqlQuery', {}).get('parseErrors'):
            print(name, '报表查询语法未通过')
            failed = True
        elif 'currentAppInstallation' in data:
            scopes = {s['handle'] for s in data['currentAppInstallation']['accessScopes']}
            print(name, '已包含 read_all_orders' if 'read_all_orders' in scopes else '未包含 read_all_orders')
        elif 'shop' in data:
            print(name, data['shop']['currencyCode'], data['shop']['ianaTimezone'])
        elif 'orders' in data:
            orders = data['orders']['nodes']
            if not orders:
                print(name, '查询成功，未返回记录，无法验证明细')
            elif name == '历史订单':
                verified = orders[0]['createdAt'][:10] < cutoff
                print(name, '已读到 60 天以前的订单' if verified else '未确认历史范围')
                failed |= not verified
            else:
                print(name, '可读取', '含商品行' if orders[0]['lineItems']['nodes'] else '无商品行')
        elif 'shopifyqlQuery' in data:
            table = data['shopifyqlQuery'].get('tableData')
            print(name, '已返回报表行' if table and table.get('rows') else '未返回报表行')
            if table and name == '历史销售汇总':
                if any(isinstance(row, dict) and str(row.get('orders', '')).isdigit()
                       and int(row['orders']) > 0 for row in table.get('rows') or []):
                    print('历史销售汇总含非零订单数')
        else:
            print(name, '可读取')
    return 2 if failed else 0


if __name__ == '__main__':
    try:
        sys.exit(check())
    except (requests.RequestException, ValueError, KeyError, EOFError, KeyboardInterrupt):
        sys.exit('检测未完成，请检查网络、店铺域名和交互式终端。')
