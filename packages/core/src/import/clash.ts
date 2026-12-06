import { parse as parseYaml } from 'yaml';
import type { ParsedNode, ProxyConfig, TlsOptions, Transport } from '../types.js';
import { ParseError, stripBrackets } from '../protocols/shared.js';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const num = (v: unknown): number | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number.parseInt(v.trim(), 10);
  return undefined;
};
const strArray = (v: unknown): string[] | undefined => {
  if (Array.isArray(v)) {
    const out = v.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean);
    return out.length ? out : undefined;
  }
  if (typeof v === 'string' && v.trim()) return [v.trim()];
  return undefined;
};
const strRecord = (v: unknown): Record<string, string> | undefined => {
  if (!isObj(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) {
    if (typeof val === 'string') out[k] = val;
  }
  return Object.keys(out).length ? out : undefined;
};

function parseClashTls(p: Obj, forceEnabled = false): TlsOptions {
  const realityOpts = isObj(p['reality-opts']) ? p['reality-opts'] : undefined;
  const enabled = forceEnabled || p['tls'] === true || Boolean(realityOpts);
  const tls: TlsOptions = { enabled };

  const sni = str(p['servername']) ?? str(p['sni']);
  if (sni) tls.sni = sni;
  const alpn = strArray(p['alpn']);
  if (alpn) tls.alpn = alpn;
  const fp = str(p['client-fingerprint']);
  if (fp) tls.fingerprint = fp;
  const skip = bool(p['skip-cert-verify']);
  if (skip !== undefined) tls.skipCertVerify = skip;

  if (realityOpts) {
    const publicKey = str(realityOpts['public-key']);
    if (publicKey) {
      tls.reality = { publicKey };
      const shortId = str(realityOpts['short-id']);
      if (shortId) tls.reality.shortId = shortId;
      const supportPq = bool(realityOpts['support-x25519mlkem768']);
      if (supportPq !== undefined) tls.reality.supportX25519Mlkem768 = supportPq;
    }
  }
  return tls;
}

function parseClashTransport(p: Obj): Transport {
  const net = (str(p['network']) ?? 'tcp').toLowerCase();
  switch (net) {
    case 'ws': {
      const opts = isObj(p['ws-opts']) ? p['ws-opts'] : {};
      const out: Transport = { network: 'ws' };
      const path = str(opts['path']);
      if (path) out.path = path;
      const headers = strRecord(opts['headers']);
      if (headers) out.headers = headers;
      const maxEarlyData = num(opts['max-early-data']);
      if (maxEarlyData !== undefined) out.maxEarlyData = maxEarlyData;
      const earlyDataHeaderName = str(opts['early-data-header-name']);
      if (earlyDataHeaderName) out.earlyDataHeaderName = earlyDataHeaderName;
      return out;
    }
    case 'grpc': {
      const opts = isObj(p['grpc-opts']) ? p['grpc-opts'] : {};
      const out: Transport = { network: 'grpc' };
      const serviceName = str(opts['grpc-service-name']);
      if (serviceName) out.serviceName = serviceName;
      return out;
    }
    case 'h2': {
      const opts = isObj(p['h2-opts']) ? p['h2-opts'] : {};
      const out: Transport = { network: 'h2' };
      const host = strArray(opts['host']);
      if (host) out.host = host;
      const path = str(opts['path']);
      if (path) out.path = path;
      return out;
    }
    case 'http': {
      const opts = isObj(p['http-opts']) ? p['http-opts'] : {};
      const out: Transport = { network: 'http' };
      const headers = isObj(opts['headers']) ? opts['headers'] : undefined;
      const host = strArray(headers?.['Host']) ?? strArray(opts['host']);
      if (host) out.host = host;
      const path = strArray(opts['path']);
      if (path) out.path = path;
      const method = str(opts['method']);
      if (method) out.method = method;
      return out;
    }
    default:
      return { network: 'tcp' };
  }
}

function parseClashProxyObject(p: Obj): ParsedNode {
  const rawType = (str(p['type']) ?? '').toLowerCase();
  const rawServer = str(p['server']);
  const port = num(p['port']);
  if (!rawType) throw new ParseError('Clash 节点缺少 type 字段', JSON.stringify(p));
  if (!rawServer) throw new ParseError('Clash 节点缺少 server 字段', JSON.stringify(p));
  if (port === undefined || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ParseError(`Clash 节点端口不合法: ${String(p['port'])}`, JSON.stringify(p));
  }

  const server = stripBrackets(rawServer).toLowerCase();
  const name = str(p['name']) ?? `${server}:${port}`;
  const udp = bool(p['udp']);

  let config: ProxyConfig;
  switch (rawType) {
    case 'vless': {
      const uuid = str(p['uuid']);
      if (!uuid) throw new ParseError('vless 节点缺少 uuid', name);
      const pe = str(p['packet-encoding']);
      config = {
        type: 'vless',
        server,
        port,
        uuid,
        tls: parseClashTls(p),
        transport: parseClashTransport(p),
        udp: udp ?? true,
        ...(str(p['flow']) ? { flow: str(p['flow']) } : {}),
        ...(pe === 'none' || pe === 'packetaddr' || pe === 'xudp' ? { packetEncoding: pe } : {}),
      };
      break;
    }
    case 'vmess': {
      const uuid = str(p['uuid']);
      if (!uuid) throw new ParseError('vmess 节点缺少 uuid', name);
      const pe = str(p['packet-encoding']);
      config = {
        type: 'vmess',
        server,
        port,
        uuid,
        alterId: num(p['alterId']) ?? 0,
        cipher: str(p['cipher']) ?? 'auto',
        tls: parseClashTls(p),
        transport: parseClashTransport(p),
        udp: udp ?? true,
        ...(pe === 'none' || pe === 'packetaddr' || pe === 'xudp' ? { packetEncoding: pe } : {}),
      };
      break;
    }
    case 'trojan': {
      const password = str(p['password']);
      if (!password) throw new ParseError('trojan 节点缺少 password', name);
      config = {
        type: 'trojan',
        server,
        port,
        password,
        tls: parseClashTls(p, true),
        transport: parseClashTransport(p),
        udp: udp ?? true,
      };
      break;
    }
    case 'ss': {
      const cipher = str(p['cipher']);
      const password = typeof p['password'] === 'string' ? p['password'] : '';
      if (!cipher) throw new ParseError('ss 节点缺少 cipher', name);
      config = {
        type: 'ss',
        server,
        port,
        cipher,
        password,
        ...(udp !== undefined ? { udp } : {}),
        ...(str(p['plugin']) ? { plugin: str(p['plugin']) } : {}),
        ...(isObj(p['plugin-opts']) ? { pluginOpts: p['plugin-opts'] } : {}),
      };
      break;
    }
    case 'hysteria2': {
      const password = typeof p['password'] === 'string' ? p['password'] : '';
      config = {
        type: 'hysteria2',
        server,
        port,
        password,
        tls: parseClashTls(p, true),
        ...(str(p['ports']) ? { ports: str(p['ports']) } : {}),
        ...(str(p['obfs']) ? { obfs: str(p['obfs']) } : {}),
        ...(str(p['obfs-password']) ? { obfsPassword: str(p['obfs-password']) } : {}),
        ...(str(p['up']) ? { up: str(p['up']) } : {}),
        ...(str(p['down']) ? { down: str(p['down']) } : {}),
        ...(str(p['fingerprint']) ? { pinSha256: str(p['fingerprint']) } : {}),
      };
      break;
    }
    case 'tuic': {
      const udpRelayMode = str(p['udp-relay-mode']);
      config = {
        type: 'tuic',
        server,
        port,
        tls: parseClashTls(p, true),
        ...(str(p['uuid']) ? { uuid: str(p['uuid']) } : {}),
        ...(str(p['password']) ? { password: str(p['password']) } : {}),
        ...(str(p['token']) ? { token: str(p['token']) } : {}),
        ...(str(p['congestion-controller']) ? { congestionController: str(p['congestion-controller']) } : {}),
        ...(udpRelayMode === 'native' || udpRelayMode === 'quic' ? { udpRelayMode } : {}),
        ...(bool(p['reduce-rtt']) !== undefined ? { reduceRtt: bool(p['reduce-rtt']) } : {}),
        ...(bool(p['disable-sni']) !== undefined ? { disableSni: bool(p['disable-sni']) } : {}),
      };
      break;
    }
    case 'anytls': {
      const password = typeof p['password'] === 'string' ? p['password'] : '';
      config = {
        type: 'anytls',
        server,
        port,
        password,
        tls: parseClashTls(p, true),
        ...(udp !== undefined ? { udp } : {}),
      };
      break;
    }
    case 'http': {
      config = {
        type: 'http',
        server,
        port,
        tls: parseClashTls(p),
        ...(str(p['username']) ? { username: str(p['username']) } : {}),
        ...(str(p['password']) ? { password: str(p['password']) } : {}),
      };
      break;
    }
    case 'socks5': {
      config = {
        type: 'socks5',
        server,
        port,
        tls: parseClashTls(p),
        ...(str(p['username']) ? { username: str(p['username']) } : {}),
        ...(str(p['password']) ? { password: str(p['password']) } : {}),
        ...(udp !== undefined ? { udp } : {}),
      };
      break;
    }
    default:
      throw new ParseError(`暂不支持的 Clash 节点协议: ${rawType}`, name);
  }

  return { name, config };
}

export interface ClashImportAttempt {
  matched: boolean;
  items: { index: number; raw: string; node?: ParsedNode; error?: string }[];
}

/**
 * 判断输入是不是 Clash YAML / JSON 配置（完整配置中的 `proxies:` 数组、
 * 单个 proxy 对象，或 proxy 对象数组）。不匹配时返回 `{ matched: false }`，
 * 交回给逐行 URI / 纯文本解析器处理。
 */
export function tryParseClashProxies(source: string): ClashImportAttempt {
  const trimmed = source.trim();
  if (!trimmed) return { matched: false, items: [] };

  const looksStructured =
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    /(?:^|\n)\s*proxies\s*:/m.test(trimmed) ||
    /(?:^|\n)\s*-\s*name\s*:/m.test(trimmed);
  if (!looksStructured) return { matched: false, items: [] };

  let parsed: unknown;
  try {
    parsed = parseYaml(trimmed);
  } catch {
    return { matched: false, items: [] };
  }

  let list: unknown[] | undefined;
  if (isObj(parsed) && Array.isArray(parsed['proxies'])) {
    list = parsed['proxies'];
  } else if (Array.isArray(parsed) && parsed.length > 0 && isObj(parsed[0]) && 'server' in parsed[0]) {
    list = parsed;
  } else if (isObj(parsed) && 'type' in parsed && 'server' in parsed && 'port' in parsed) {
    list = [parsed];
  }

  if (!list) return { matched: false, items: [] };

  const items: ClashImportAttempt['items'] = [];
  list.forEach((entry, idx) => {
    const raw = isObj(entry) ? (str(entry['name']) ?? JSON.stringify(entry)) : String(entry);
    if (!isObj(entry)) {
      items.push({ index: idx + 1, raw, error: '不是合法的 Clash 节点对象' });
      return;
    }
    try {
      items.push({ index: idx + 1, raw, node: parseClashProxyObject(entry) });
    } catch (error) {
      items.push({ index: idx + 1, raw, error: error instanceof Error ? error.message : String(error) });
    }
  });

  return { matched: true, items };
}
