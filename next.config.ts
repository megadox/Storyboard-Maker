import os from "node:os";
import type { NextConfig } from "next";

/**
 * 개발 서버를 같은 네트워크의 다른 기기에서 열 때(http://<이 PC의 IP>:3000)
 * Next.js 는 dev 리소스(/_next/*, HMR)를 막는다 → 화면이 "불러오는 중"에서 멈춘다.
 * 이 PC의 IPv4 주소들을 허용한다(DHCP 로 주소가 바뀌어도 서버 시작 시 다시 계산).
 * 다른 호스트를 더하려면 STORYBOARD_DEV_ORIGINS="host1,host2".
 */
const lanAddresses = Object.values(os.networkInterfaces())
  .flat()
  .filter((a): a is os.NetworkInterfaceInfo => !!a && a.family === "IPv4" && !a.internal)
  .map((a) => a.address);
const extra = (process.env.STORYBOARD_DEV_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  serverExternalPackages: ["mammoth"],
  allowedDevOrigins: [...new Set([...lanAddresses, ...extra])],
};

export default nextConfig;
