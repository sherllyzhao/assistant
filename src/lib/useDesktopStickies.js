import { useEffect, useRef } from "react";
import { applyStickyCommand, createStickySnapshot } from "./desktopSticky.js";

export function useDesktopStickies({ data, ready, scope, message, sessionRef, onNavigate, onHide, onError }) {
  const current = useRef(null);
  current.current = { ready, scope, sessionRef, onNavigate, onHide, onError };

  useEffect(() => {
    const bridge = window.sherlly;
    if (!bridge?.onStickyCommand) return;
    const stopCommands = bridge.onStickyCommand(async ({ requestId, scope: requestScope, command }) => {
      const owner = current.current;
      let result;
      let attempted = false;
      const session = owner.sessionRef.current;
      try {
        if (!owner.ready || !session || owner.scope !== requestScope) {
          throw new Error("账号或数据已变化，请等待便签重新加载");
        }
        attempted = true;
        const saved = await session.edit((latest) => applyStickyCommand(latest, command));
        if (owner.sessionRef.current !== session || current.current.scope !== requestScope) {
          throw new Error("账号已切换，请在当前账号查看操作结果");
        }
        result = { ok: true, pending: Boolean(saved?.pending) };
      } catch (error) {
        result = { ok: false, message: error.message || "保存失败，请稍后重试" };
        if (attempted && owner.sessionRef.current === session && current.current.scope === requestScope) owner.onError(error);
      }
      bridge.replyStickyCommand({ requestId, result }).catch(console.error);
    });
    const stopNavigation = bridge.onDesktopNavigate((target) => current.current.onNavigate(target));
    const stopHide = bridge.onWindowHidden(() => current.current.onHide());
    return () => { stopCommands(); stopNavigation(); stopHide(); };
  }, []);

  useEffect(() => {
    window.sherlly?.publishStickySnapshot?.(createStickySnapshot(data, { ready, scope, message }))
      .catch(console.error);
  }, [data, ready, scope, message]);
}
