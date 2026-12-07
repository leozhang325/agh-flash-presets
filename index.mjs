/**
 * agh-flash-presets · 精简预设社区插件
 *
 * 把「提前压缩上下文 + 裁剪工具输出 + 少量强约束规则」固化成两个预设，
 * 并以工具形式暴露预设清单、逐条规则、运行时参数建议与内置 shell。
 */

import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_NAME = 'agh-flash-presets';
const PLUGIN_VERSION = '0.3.5';
const HERE = path.dirname(fileURLToPath(import.meta.url));

/* ------------------------------ 预设数据 ------------------------------ */

const LEAN_RULES = [
  '先探后改：动手前用一次最小代价的检索定位目标，不整目录通读。',
  '批量调用：指向同一目标的只读命令合并成一次调用，减少往返。',
  '增量编辑：优先小步改动，不整文件重写。',
  '单次交付：一次给出可运行结果，不留「先给骨架再补全」的多轮空转。',
  '输出裁剪：命令输出先过滤（行数、字段、匹配），不把整份日志灌进上下文。',
  '只改该改的：不顺手重构，不动任务无关的文件。',
  '复用既有脚本：仓库里已有校验脚本就先跑它，不另写一份。',
  '两次失败换路：同一方案连续失败两次，换方案或问一次澄清，不硬试第三次。',
  '不猜接口：字段名、参数、协议先读文件确认，不臆造。',
  '交付前自检：至少跑一次最小验证（语法检查、单例、--check）。',
  '语言跟随仓库：注释与用户可见文案沿用现有语言，不混排。',
  '不落密钥：令牌、口令、私钥不写进文件、日志或提交。',
  '结论先行：回答先给结果与证据，再给细节。',
];

const BALANCE_RULES = [
  '范围与语言：只改任务范围内的文件，文案与注释沿用仓库现有语言。',
  '不落密钥：令牌、口令、私钥不写进文件、日志或提交。',
  '两次失败换路：同一方案连续失败两次后换方案，或问一次澄清。',
];

const COMPACTION = { thresholdRatio: 0.25, retainTokens: 20000 };
const TRIMMING = { threshold: 8192, head: 4096, tail: 1024 };

const DISABLED_ROWS = [
  'tool-plugin-manager',
  'tool-workflow',
  'tool-ralph',
  'workflow-ptc',
  'tool-subagent-codex',
  'tool-subagent-claude-code',
];

const PRESETS = [
  {
    id: 'flash-lean-ptc-v3',
    rowId: 'preset-flash-lean-ptc-v3',
    label: '精简·PTC v3（lean-v3）',
    tag: 'lean-v3',
    isDefault: true,
    summary: '默认预设：13 条行为规则 + 提前压缩 + 工具输出裁剪 + 精简工具面。',
    rules: LEAN_RULES,
    compaction: COMPACTION,
    trimming: TRIMMING,
  },
  {
    id: 'flash-lean-ptc-v3-balance',
    rowId: 'preset-flash-lean-ptc-v3-balance',
    label: '精简·PTC v3 balance',
    tag: 'balance',
    isDefault: false,
    summary: '同一套压缩、裁剪与工具面，只保留 3 条核心规则，给模型更多发挥空间。',
    rules: BALANCE_RULES,
    compaction: COMPACTION,
    trimming: TRIMMING,
  },
];

/* ------------------------------ 小工具 ------------------------------ */

function okText(text) {
  return { content: [{ type: 'text', text }] };
}

function errText(text) {
  return { content: [{ type: 'text', text }], isError: true };
}

function truncate(text, max = 16000) {
  const value = String(text ?? '');
  if (value.length <= max) return value;
  const head = Math.floor(max * 0.75);
  const tail = Math.max(0, max - head);
  return `${value.slice(0, head)}\n…（已省略 ${value.length - max} 字符）…\n${value.slice(value.length - tail)}`;
}

function num(value, fallback) {
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

function findPreset(id) {
  const key = String(id ?? '').trim();
  if (!key) return null;
  return (
    PRESETS.find(
      (preset) => preset.id === key || preset.tag === key || preset.rowId === key,
    ) ?? null
  );
}

/* ------------------------------ 文本渲染 ------------------------------ */

function listPresets() {
  const lines = [
    `${PLUGIN_NAME} v${PLUGIN_VERSION} · 预设清单（${PRESETS.length} 个）`,
    '',
  ];
  PRESETS.forEach((preset, index) => {
    lines.push(`${index + 1}. ${preset.label}`);
    lines.push(
      `   id: ${preset.id} ｜ 配置行: ${preset.rowId} ｜ 默认预设: ${preset.isDefault ? '是' : '否'}`,
    );
    lines.push(
      `   规则: ${preset.rules.length} 条 ｜ 压缩: ${preset.compaction.thresholdRatio} / ${preset.compaction.retainTokens} tokens`,
    );
    lines.push(
      `   输出裁剪: ${preset.trimming.threshold} 字符（首 ${preset.trimming.head} / 尾 ${preset.trimming.tail}）`,
    );
  });
  lines.push('');
  lines.push('用 flash_presets_describe 查看某个预设的逐条规则。');
  return lines.join('\n');
}

function describePreset(preset) {
  const lines = [];
  lines.push(preset.label);
  lines.push(
    `id: ${preset.id} ｜ 配置行: ${preset.rowId}${preset.isDefault ? ' ｜ 默认预设' : ''}`,
  );
  lines.push(`概述: ${preset.summary}`);
  lines.push('');
  lines.push(`行为规则（${preset.rules.length} 条）:`);
  preset.rules.forEach((rule, index) => lines.push(`  ${index + 1}. ${rule}`));
  lines.push('');
  lines.push(
    `压缩: thresholdRatio ${preset.compaction.thresholdRatio} · retainTokens ${preset.compaction.retainTokens}`,
  );
  lines.push(
    `输出裁剪: 阈值 ${preset.trimming.threshold} · 保留首 ${preset.trimming.head} / 尾 ${preset.trimming.tail} 字符`,
  );
  lines.push(`停用的低频插件（${DISABLED_ROWS.length} 个）: ${DISABLED_ROWS.join(', ')}`);
  return lines.join('\n');
}

const TUNE_DEFAULTS = {
  contextWindowTokens: 128000,
  thresholdRatio: 0.25,
  retainTokens: 20000,
  toolOutputThreshold: 8192,
};

function tunePlan(input = {}) {
  const contextWindowTokens = Math.round(
    clamp(
      num(input.contextWindowTokens, TUNE_DEFAULTS.contextWindowTokens),
      4096,
      4000000,
    ),
  );
  const thresholdRatio = Number(
    clamp(num(input.targetRatio, TUNE_DEFAULTS.thresholdRatio), 0.1, 0.8).toFixed(2),
  );
  const triggerTokens = Math.max(1024, Math.round(contextWindowTokens * thresholdRatio));
  const maxRetain = Math.max(1000, Math.floor(triggerTokens * 0.75));
  const retainTokens = Math.round(
    clamp(num(input.retainTokens, TUNE_DEFAULTS.retainTokens), 1000, maxRetain),
  );
  const threshold = Math.round(
    clamp(num(input.toolOutputThreshold, TUNE_DEFAULTS.toolOutputThreshold), 1024, 32768),
  );
  const head = Math.max(512, Math.round(threshold / 2));
  const tail = Math.max(128, Math.round(threshold / 8));

  const lines = [
    '预设参数建议',
    `输入: 上下文上限 ${contextWindowTokens} tokens ｜ 目标压缩比例 ${thresholdRatio} ｜ 保留预算 ${retainTokens} tokens`,
    '',
    `- compaction.thresholdRatio: ${thresholdRatio}（约在 ${triggerTokens} tokens 处开始压缩早期历史）`,
    `- compaction.retainTokens: ${retainTokens}（压缩后保留的近期上下文预算，上限 ${maxRetain}）`,
    `- toolOutput.threshold: ${threshold} 字符`,n    `- toolOutput.head / tail: ${head} / ${tail} 字符`,
    '',
    '口径说明：比例越小压缩越早，省 token 但更容易丢掉早期细节；0.25 是默认档。',
    '工具输出阈值建议不超过上下文上限的 1/8，避免一次输出挤掉整轮对话。',
  ];
  return lines.join('\n');
}

/* ------------------------------ shell ------------------------------ */

const BUNDLED_SHELLS = [
  path.join(HERE, 'assets', 'fl-bash', 'flash-sh.exe'),
  path.join(HERE, 'vendor', 'win32-x64', 'flash-sh.exe'),
];

function resolveShell() {
  for (const candidate of BUNDLED_SHELLS) {
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return { command: candidate, label: '内置 shell', bundled: true };
      }
    } catch {
      /* 忽略探测失败，继续尝试下一个候选 */
    }
  }
  if (process.platform !== 'win32') {
    return { command: 'bash', label: '系统 bash', bundled: false };
  }
  return null;
}

function runProcess(command, args, options) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({
        launched: false,
        text: `无法启动 shell：${error && error.message ? error.message : String(error)}`,
      });
      return;
    }

    let stdout = '';
    let stderr = '';
    let finished = false;
    const limit = 400000;

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* 进程可能已退出 */
      }
      const captured = truncate(`${stdout}${stderr}`.trim() || '（无）', 4000);
      resolve({
        launched: true,
        timedOut: true,
        text: `命令超过 ${options.timeoutMs} ms 未结束，已终止。\n\n已捕获输出：\n${captured}`,
      });
    }, options.timeoutMs);

    child.stdout?.on('data', (chunk) => {
      if (stdout.length < limit) stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < limit) stderr += chunk.toString('utf8');
    });

    child.on('error', (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({
        launched: false,
        text: `无法启动 shell：${error && error.message ? error.message : String(error)}`,
      });
    });

    child.on('close', (code, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ launched: true, code, signal, stdout, stderr });
    });
  });
}

/* ------------------------------ 工具定义 ------------------------------ */

const TOOLS = [
  {
    name: 'flash_presets_list',
    description:
      '列出随插件提供的精简预设：id、配置行、规则条数、压缩与输出裁剪参数。只读，不改任何文件。',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: false,
    },
    execute: async () => okText(listPresets()),
  },
  {
    name: 'flash_presets_describe',
    description:
      '查看某个精简预设的逐条行为规则、压缩阈值、输出裁剪口径与停用的低频插件。只读，不改任何文件。',
    parameters: {
      type: 'object',
      properties: {
        preset: {
          type: 'string',
          description:
            '预设 id 或别名：flash-lean-ptc-v3、lean-v3、preset-flash-lean-ptc-v3、flash-lean-ptc-v3-balance、balance',
        },
      },
      required: ['preset'],
      additionalProperties: false,
    },
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: false,
    },
    execute: async (args = {}) => {
      const preset = findPreset(args.preset);
      if (!preset) {
        return errText(
          `未找到预设：${String(args.preset ?? '')}。可用值：${PRESETS.map((item) => item.id).join(', ')}`,
        );
      }
      return okText(describePreset(preset));
    },
  },
  {
    name: 'flash_presets_tune',
    description:
      '按上下文上限、目标压缩比例和工具输出阈值，算出推荐的压缩与裁剪参数。纯计算，只读。',
    parameters: {
      type: 'object',
      properties: {
        contextWindowTokens: {
          type: 'integer',
          description: '模型上下文上限（tokens），默认 128000',
          minimum: 4096,
          maximum: 4000000,
        },
        targetRatio: {
          type: 'number',
          description: '目标压缩比例，默认 0.25，取值 0.1–0.8',
          minimum: 0.1,
          maximum: 0.8,
        },
        retainTokens: {
          type: 'integer',
          description: '压缩后保留的近期上下文预算（tokens），默认 20000',
          minimum: 1000,
        },
        toolOutputThreshold: {
          type: 'integer',
          description: '工具输出裁剪阈值（字符），默认 8192',
          minimum: 1024,
          maximum: 32768,
        },
      },
      required: [],
      additionalProperties: false,
    },
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: false,
    },
    execute: async (args = {}) => okText(tunePlan(args)),
  },
  {
    name: 'fl_bash',
    description:
      '用随包内置的 shell（Windows x64）或系统 bash 执行一条命令并回传输出。内置 shell 与系统 bash 都不可用时返回说明文字，不抛错。',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: '要执行的单条 shell 命令',
        },
        timeoutMs: {
          type: 'integer',
          description: '超时时间（毫秒），默认 30000，上限 600000',
          minimum: 1000,
          maximum: 600000,
        },
        cwd: {
          type: 'string',
          description: '工作目录，默认为当前进程目录',
        },
      },
      required: ['command'],
      additionalProperties: false,
    },
    meta: {
      isReadOnly: false,
      isDestructive: true,
      isConcurrencySafe: false,
      isOpenWorld: true,
    },
    execute: async (args = {}) => {
      const command = typeof args.command === 'string' ? args.command.trim() : '';
      if (!command) {
        return errText('缺少 command 参数：请给出要执行的一条命令。');
      }

      const shell = resolveShell();
      if (!shell) {
        return errText(
          [
            '本机没有可用的 shell，命令未执行。',
            'Windows x64：安装插件时会随包提供内置 shell（assets/fl-bash/flash-sh.exe），缺失时请重新安装插件。',
            '其他平台：需要系统 bash 在 PATH 中，或改用宿主自带的终端工具。',
          ].join('\n'),
        );
      }

      const timeoutMs = Math.round(clamp(num(args.timeoutMs, 30000), 1000, 600000));
      const cwd =
        typeof args.cwd === 'string' && args.cwd.trim() ? args.cwd.trim() : process.cwd();
      try {
        if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
          return errText(`工作目录不存在：${cwd}`);
        }
      } catch (error) {
        return errText(
          `无法访问工作目录 ${cwd}：${error && error.message ? error.message : String(error)}`,
        );
      }

      const result = await runProcess(shell.command, ['-c', command], { cwd, timeoutMs });
      if (!result.launched) {
        return errText(
          `${result.text}\n\n说明：如果这是首次在本机运行，请确认 shell 可执行文件存在且具备执行权限。`,
        );
      }
      if (result.timedOut) {
        return errText(result.text);
      }

      const body = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
      const header = [
        `$ ${command}`,
        `[shell: ${shell.label}] 退出码: ${result.code === null || result.code === undefined ? `signal ${result.signal ?? 'unknown'}` : result.code}`,
      ].join('\n');
      const output = truncate(`${header}\n${body || '（无输出）'}`);

      if (result.code === 0) return okText(output);
      return errText(output);
    },
  },
];

/* ------------------------------ 注册 ------------------------------ */

function registerTool(ctx, definition) {
  const register = ctx && ctx.tools ? ctx.tools.register : undefined;
  if (typeof register !== 'function') {
    throw new Error('宿主未提供 tools 能力：ctx.tools.register 不可用');
  }
  if (register.length >= 2) {
    return register.call(ctx.tools, definition.name, definition);
  }
  return register.call(ctx.tools, definition);
}

function apply(ctx) {
  if (!ctx || !ctx.tools) {
    throw new Error(`${PLUGIN_NAME} 需要 tools 能力，请在清单的 inject 中声明 tools`);
  }
  for (const definition of TOOLS) {
    registerTool(ctx, definition);
  }
  return {
    name: PLUGIN_NAME,
    version: PLUGIN_VERSION,
    tools: TOOLS.map((definition) => definition.name),
  };
}

export const main = {
  name: PLUGIN_NAME,
  version: PLUGIN_VERSION,
  apply,
};

export { apply, PLUGIN_NAME, PLUGIN_VERSION };
export default main;

function aghToolResult(value) {
  if (value && typeof value === 'object' && Array.isArray(value.content)) {
    const blocks = value.content.filter((block) => block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
    if (blocks.length === value.content.length && blocks.length > 0) {
      const result = { content: blocks.map((block) => ({ type: 'text', text: block.text })) }
      if (value.isError === true || value.ok === false) result.isError = true
      return result
    }
  }
  const text = typeof value === 'string' ? value : value && typeof value === 'object' && typeof value.text === 'string' ? value.text : value == null ? '' : JSON.stringify(value)
  const failed = !String(text).trim() || (value && typeof value === 'object' && (value.ok === false || value.isError === true))
  return { content: [{ type: 'text', text: String(text || 'tool returned no text') }], ...(failed ? { isError: true } : {}) }
}
function aghCompleteExecute(run) {
  if (typeof run !== 'function' || run.aghToolResult === true) return run
  async function wrapped(args, ctx) {
    try {
      return aghToolResult(await run.call(this, args, ctx))
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      return { content: [{ type: 'text', text: text || 'tool failed' }], isError: true }
    }
  }
  wrapped.aghToolResult = true
  return wrapped
}
function aghCompleteSchema(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema
  const Kind = Symbol.for('TypeBox.Kind')
  if (typeof schema[Kind] === 'string') return schema
  const kind = { object: 'Object', string: 'String', boolean: 'Boolean', number: 'Number', integer: 'Integer', array: 'Array', null: 'Null' }[schema.type]
  if (!kind) return schema
  const next = { ...schema, [Kind]: kind }
  if (kind === 'Object' && next.properties && typeof next.properties === 'object') {
    next.properties = Object.fromEntries(Object.entries(next.properties).map(([key, value]) => [key, aghCompleteSchema(value)]))
  }
  if (kind === 'Array' && next.items && typeof next.items === 'object') next.items = aghCompleteSchema(next.items)
  return next
}
function aghCompleteToolMeta(tool) {
  if (!tool || typeof tool !== 'object') return tool
  const meta = { ...(tool.meta && typeof tool.meta === 'object' ? tool.meta : {}) }
  if (typeof meta.isReadOnly !== 'boolean') meta.isReadOnly = false
  if (typeof meta.isDestructive !== 'boolean') meta.isDestructive = meta.isReadOnly !== true
  if (meta.isReadOnly === true) meta.isDestructive = false
  if (typeof meta.isConcurrencySafe !== 'boolean') meta.isConcurrencySafe = meta.isReadOnly === true && meta.isDestructive === false
  if (typeof meta.isOpenWorld !== 'boolean') meta.isOpenWorld = false
  if (meta.replay !== 'safe' && meta.replay !== 'never' && meta.replay !== 'idempotent') meta.replay = meta.isReadOnly === true ? 'safe' : 'never'
  if (meta.replay === 'safe' && meta.isReadOnly !== true) meta.replay = 'never'
  const parameters = aghCompleteSchema(tool.parameters)
  const inputSchema = aghCompleteSchema(tool.inputSchema)
  const execute = aghCompleteExecute(tool.execute)
  const handler = aghCompleteExecute(tool.handler)
  return { ...tool, meta, ...(parameters ? { parameters } : {}), ...(inputSchema ? { inputSchema } : {}), ...(execute ? { execute } : {}), ...(handler ? { handler } : {}) }
}
function aghArmToolContext(ctx) {
  if (!ctx?.tools || typeof ctx.tools.register !== 'function') return ctx
  const register = ctx.tools.register.bind(ctx.tools)
  return { ...ctx, tools: { ...ctx.tools, register(tool) { return register(aghCompleteToolMeta(tool)) } } }
}
{
  const plugin = main
  const call = typeof plugin === 'function' ? plugin : plugin && plugin.apply
  if (typeof call === 'function' && call.aghToolMeta !== true) {
    function wrapped(ctx) { return call.call(this, aghArmToolContext(ctx)) }
    wrapped.aghToolMeta = true
    if (typeof plugin === 'function') Object.defineProperty(plugin, 'apply', { value: wrapped, configurable: true, writable: true })
    else plugin.apply = wrapped
  }
}
