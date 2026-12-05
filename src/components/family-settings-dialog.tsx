"use client";

import { useEffect, useRef, useState } from "react";
import { Download, KeyRound, Settings2, BookOpen, X } from "lucide-react";
import { FamilyFutureRules, FamilyProgress } from "@/components/family-progress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Profile = {
  id: string;
  name: string;
  email: string;
  gradeLabel?: string;
  learningProfile?: string | null;
  curriculumOverrides?: string | null;
};

export function FamilySettingsDialog({
  open,
  onClose,
  admin,
  profile,
  onSaveProgress,
  onExportBackup,
  onModelSaved,
  onNotice,
}: {
  open: boolean;
  onClose: () => void;
  admin: boolean;
  profile?: Profile;
  onSaveProgress: (body: unknown) => Promise<void>;
  onExportBackup: () => Promise<void>;
  onModelSaved: () => Promise<void>;
  onNotice: (msg: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"model" | "curriculum" | "account">(admin ? "model" : "account");
  const [busy, setBusy] = useState("");
  const [localNotice, setLocalNotice] = useState("");

  const [config, setConfig] = useState({
    id: "family-main",
    name: "家庭主模型",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-flash",
    apiKey: "",
  });
  const [localConfig, setLocalConfig] = useState({
    enabled: false,
    preferLocal: false,
    baseUrl: "",
    model: "",
    apiKey: "",
    timeoutMs: 6000,
  });
  const [newPassword, setNewPassword] = useState("");

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setLocalNotice("");
      dlg.showModal();
      if (admin) {
        fetch("/api/settings")
          .then((r) => r.json())
          .then((data) => {
            const inst = data.openai?.instances?.find(
              (i: { id: string }) => i.id === data.openai.activeInstanceId,
            );
            if (inst) setConfig(inst);
            if (data.localText) setLocalConfig(data.localText);
          })
          .catch(() => {});
      }
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open, admin]);

  // Light-dismiss fallback for Safari
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) onClose();
    };
    dlg.addEventListener("pointerdown", onDown);
    dlg.addEventListener("pointerup", onUp);
    return () => {
      dlg.removeEventListener("pointerdown", onDown);
      dlg.removeEventListener("pointerup", onUp);
    };
  }, [onClose]);

  async function saveModel() {
    setBusy("保存模型设置中…");
    setLocalNotice("");
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aiProvider: "openai",
          allowRegistration: false,
          localText: localConfig,
          openai: { instances: [config], activeInstanceId: config.id },
          timeouts: { analyze: 120000 },
        }),
      });
      if (!res.ok) throw new Error("设置保存失败，请检查地址和密钥。");
      setConfig({ ...config, apiKey: "********" });
      setLocalConfig({ ...localConfig, apiKey: localConfig.apiKey ? "********" : "" });
      await onModelSaved();
      setLocalNotice("模型配置已保存并生效。");
    } catch (err) {
      setLocalNotice(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy("");
    }
  }

  async function savePassword() {
    setBusy("修改密码中…");
    setLocalNotice("");
    try {
      const res = await fetch("/api/user", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPassword }),
      });
      if (!res.ok) throw new Error("密码修改失败");
      setNewPassword("");
      onNotice("密码已更新。");
      onClose();
    } catch (err) {
      setLocalNotice(err instanceof Error ? err.message : "修改失败");
    } finally {
      setBusy("");
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="family-settings-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[min(92vw,760px)] max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white/95 px-5 py-4 backdrop-blur">
        <div className="flex items-center gap-2">
          <Settings2 className="h-5 w-5 text-emerald-600" />
          <h1 id="family-settings-title" className="text-lg font-bold">
            系统与学习设置
          </h1>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭设置"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="border-b bg-slate-50/70 px-5">
        <div role="tablist" aria-label="设置分类" className="flex gap-5 overflow-x-auto">
          {admin && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "model"}
              onClick={() => setTab("model")}
              className={`py-3 text-sm font-medium whitespace-nowrap ${
                tab === "model" ? "text-emerald-700" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              模型设置
            </button>
          )}
          {admin && profile && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "curriculum"}
              onClick={() => setTab("curriculum")}
              className={`flex items-center gap-1.5 py-3 text-sm font-medium whitespace-nowrap ${
                tab === "curriculum" ? "text-emerald-700" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <BookOpen className="h-4 w-4" />
              教材与进度
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={tab === "account"}
            onClick={() => setTab("account")}
            className={`flex items-center gap-1.5 py-3 text-sm font-medium whitespace-nowrap ${
              tab === "account" ? "text-emerald-700" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <KeyRound className="h-4 w-4" />
            账号与数据备份
          </button>
        </div>
      </div>

      <div className="space-y-4 p-5">
        {localNotice && (
          <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
            {localNotice}
          </div>
        )}

        {tab === "model" && admin && (
          <div className="space-y-3.5">
            <p className="text-xs text-slate-500">
              配置支持视觉识别的 OpenAI 兼容模型（当前已接入 DeepSeek Flash）。已有密钥显示为 ********，留空或保持不变则沿用原密钥。
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium">
                接口地址
                <Input
                  className="mt-1"
                  value={config.baseUrl}
                  onChange={(e) => setConfig({ ...config, baseUrl: e.target.value })}
                />
              </label>
              <label className="block text-sm font-medium">
                模型名称
                <Input
                  className="mt-1"
                  value={config.model}
                  onChange={(e) => setConfig({ ...config, model: e.target.value })}
                />
              </label>
            </div>
            <label className="block text-sm font-medium">
              API Key
              <Input
                className="mt-1"
                type="password"
                autoComplete="off"
                value={config.apiKey}
                onChange={(e) => setConfig({ ...config, apiKey: e.target.value })}
              />
            </label>

            <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm">
              <summary className="cursor-pointer font-medium text-slate-700">
                可选：本地文本讲解备用接口
              </summary>
              <div className="mt-3 space-y-2.5">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={localConfig.enabled}
                    onChange={(e) => setLocalConfig({ ...localConfig, enabled: e.target.checked })}
                  />
                  启用本地／备用讲解接口
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={localConfig.preferLocal}
                    onChange={(e) => setLocalConfig({ ...localConfig, preferLocal: e.target.checked })}
                  />
                  讲解默认优先本地
                </label>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <Input
                    placeholder="http://Mac局域网地址:端口/v1"
                    value={localConfig.baseUrl}
                    onChange={(e) => setLocalConfig({ ...localConfig, baseUrl: e.target.value })}
                  />
                  <Input
                    placeholder="本地模型名"
                    value={localConfig.model}
                    onChange={(e) => setLocalConfig({ ...localConfig, model: e.target.value })}
                  />
                </div>
              </div>
            </details>

            <div className="flex justify-end">
              <Button disabled={!!busy || !config.model || !config.apiKey} onClick={saveModel}>
                {busy || "保存模型配置"}
              </Button>
            </div>
          </div>
        )}

        {tab === "curriculum" && admin && profile && (
          <div className="space-y-3">
            <FamilyProgress profile={profile} save={onSaveProgress} />
            <FamilyFutureRules key={profile.id} profile={profile} save={onSaveProgress} />
          </div>
        )}

        {tab === "account" && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-200 p-4">
              <h2 className="font-semibold text-slate-900">修改登录密码</h2>
              <p className="mt-1 text-xs text-slate-500">密码长度至少 10 位，保存后下次登录生效。</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Input
                  type="password"
                  autoComplete="new-password"
                  placeholder="输入新密码（至少 10 位）"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="max-w-xs"
                />
                <Button disabled={!!busy || newPassword.length < 10} onClick={savePassword}>
                  保存密码
                </Button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <h2 className="font-semibold text-slate-900">家庭数据备份导出</h2>
              <p className="mt-1 text-xs text-slate-500">
                导出当前所有错题、解析与作答记录为 JSON 备份文件（建议配合宿主机定时任务定期做 SQLite 快照备份）。
              </p>
              <Button
                variant="outline"
                className="mt-3 gap-2"
                onClick={() => {
                  void onExportBackup();
                }}
              >
                <Download className="h-4 w-4" />
                立即导出 JSON 备份
              </Button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
