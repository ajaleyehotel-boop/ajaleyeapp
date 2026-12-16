// @vitest-environment jsdom
import { act,render } from "@testing-library/react";
import { expect,it,vi } from "vitest";
import { LivePortalUpdates } from "./LivePortalUpdates";

const navigation=vi.hoisted(()=>({path:"/staff/orders",router:{refresh:vi.fn()}}));
vi.mock("next/navigation",()=>({usePathname:()=>navigation.path,useRouter:()=>navigation.router}));

it("keeps the update cursor during navigation and refreshes once after a batch",async()=>{
  vi.useFakeTimers();
  const response=(cursor:string,events:object[],hasMore=false,resetRequired=false)=>({
    ok:true,json:async()=>({cursor,events,hasMore,resetRequired,pollAfterMs:5000}),
  });
  const fetch=vi.fn()
    .mockResolvedValueOnce(response("5",[],false,true))
    .mockResolvedValueOnce(response("6",[{id:"event",cursor:"6"}],true))
    .mockResolvedValueOnce(response("7",[{id:"next-event",cursor:"7"}]));
  vi.stubGlobal("fetch",fetch);
  const view=render(<LivePortalUpdates scope="staff"/>);
  try{
    await act(async()=>{await vi.advanceTimersByTimeAsync(1200);});
    expect(navigation.router.refresh).not.toHaveBeenCalled();
    navigation.path="/staff/indoor-bar";
    view.rerender(<LivePortalUpdates scope="staff"/>);
    await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
    expect(fetch.mock.calls[1][0]).toContain("cursor=5");
    expect(navigation.router.refresh).not.toHaveBeenCalled();
    await act(async()=>{await vi.advanceTimersByTimeAsync(50);});
    expect(fetch.mock.calls[2][0]).toContain("cursor=6");
    expect(navigation.router.refresh).toHaveBeenCalledOnce();
  }finally{
    view.unmount();vi.unstubAllGlobals();vi.useRealTimers();
  }
});
