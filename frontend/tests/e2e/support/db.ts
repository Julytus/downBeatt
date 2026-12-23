import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ENV_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../backend/.env");

function env(key: string): string {
  const line = fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  return line?.slice(key.length + 1).trim().replace(/^["']|["']$/g, "") ?? "";
}

/**
 * Chạy một câu SQL trên MySQL local (container downBeat-mysql). Chỉ dùng để dựng trạng thái theo thời gian
 * mà API không tạo được (đơn quá 24 giờ, thuê bao hết hạn), và chỉ sửa bản ghi do chính ca kiểm thử tạo ra.
 */
export function sql(statement: string): string {
  return execFileSync(
    "docker",
    ["exec", "-e", `MYSQL_PWD=${env("MYSQL_ROOT_PASSWORD")}`, "downBeat-mysql", "mysql", "-uroot", "-N",
      process.env.E2E_MYSQL_DATABASE ?? env("MYSQL_DATABASE"), "-e", statement],
    { encoding: "utf8" }
  ).trim();
}
