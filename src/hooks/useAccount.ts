"use client";
/**
 * The account and the saved game in the cloud. What is achieved on this device is joined with the account's
 * when the player enters, and every change goes up a moment later.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { account } from "@/lib/account/client";
import type { AccountPayload, Credentials } from "@/lib/account/types";
import { useProgress } from "@/stores/progress";

const KEY = ["account"];
const WAIT = 4000;

export function useAccount() {
  return useQuery({ queryKey: KEY, queryFn: account.read, retry: false, staleTime: 5 * 60_000 });
}

export function useAccountActions() {
  const client = useQueryClient();
  const enter = async (): Promise<void> => {
    const payload = await account.read();
    client.setQueryData<AccountPayload>(KEY, payload);
  };
  const leave = (): void => {
    useProgress.getState().clear();
    client.setQueryData<AccountPayload>(KEY, (old) => old && { ...old, username: null, progress: null });
  };
  return {
    signIn: useMutation({ mutationFn: (data: Credentials) => account.signIn(data), onSuccess: enter }),
    signUp: useMutation({ mutationFn: (data: Credentials) => account.signUp(data), onSuccess: enter }),
    signOut: useMutation({
      mutationFn: async () => {
        await account.save(useProgress.getState().progress);
        await account.signOut();
      },
      onSuccess: leave,
    }),
    remove: useMutation({ mutationFn: (password: string) => account.remove(password), onSuccess: leave }),
  };
}

/** Keeps this device and the cloud in step while the page is open. Use it once. */
export function useCloudSave(): void {
  const { data } = useAccount();
  const username = data?.username ?? null;
  const cloud = data?.progress ?? null;

  useEffect(() => {
    if (!username || !cloud) return;
    const save = (): void => {
      account.save(useProgress.getState().progress).catch((error: unknown) => {
        // It stays in this browser and goes up with the next change.
        console.warn("The game could not be saved in the account", error);
      });
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = useProgress.subscribe((state, before) => {
      if (state.progress === before.progress) return;
      clearTimeout(timer);
      timer = setTimeout(save, WAIT);
    });
    useProgress.getState().join(cloud);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [username, cloud]);
}
