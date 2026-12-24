import type { APIRequestContext, Page } from "@playwright/test";
import { ACCOUNTS, docShot, expect, signInAs, test } from "./support/fixtures";

/**
 * Nghiệm thu 4 trang quản trị phân quyền: /admin/chuc-vu, /admin/phan-quyen, /admin/tai-nguyen, /admin/module.
 * Cần backend :9500 đã chạy Flyway V4 (module SYSTEM + resource MODULE / RESOURCE / ROLE / PERMISSION).
 *   Chỉ API:   E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/phan-quyen.spec.ts -g "API" --reporter=line
 *   Toàn bộ:   pnpm test:e2e tests/e2e/phan-quyen.spec.ts --workers=1 --reporter=line
 * Chạy tuần tự: vài test cấp / gỡ quyền của chức vụ seed "Không quyền" (id 2) và luôn gỡ lại cuối test.
 */
test.describe.configure({ mode: "serial" });

const NOACCESS_ROLE_ID = 2;
const uid = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

interface Envelope<T> {
  code: number;
  message: string;
  errorCode?: string;
  result: T;
}
interface Paged<T> {
  total: number;
  page: number;
  items: T[];
}
interface Resource {
  id: number;
  code: string;
  name: string;
  uri: string;
  actions: string;
  active: number;
  moduleId: number | null;
  grantedActions?: string;
}
interface Role {
  id: number;
  name: string;
  isDefault: number;
  isOperator: number;
}
interface Module {
  id: number;
  name: string;
  code: string;
  active: number;
}

async function ok<T>(res: Awaited<ReturnType<APIRequestContext["get"]>>): Promise<T> {
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as Envelope<T>;
  expect(body.code).toBe(200);
  return body.result;
}

async function fail(res: Awaited<ReturnType<APIRequestContext["get"]>>, status: number, message?: string) {
  expect(res.status(), await res.text()).toBe(status);
  const body = (await res.json()) as Envelope<unknown>;
  if (message) expect(body.message).toBe(message);
  return body;
}

const createResource = (api: APIRequestContext, code: string, actions = '["VIEW","ADD"]') =>
  api
    .post("resource/update", {
      data: { name: `E2E tài nguyên ${code}`, code, uri: `/${code.toLowerCase().replace(/_/g, "-")}/`, actions }
    })
    .then((r) => ok<Resource>(r));

const createRole = (api: APIRequestContext, name: string) =>
  api.post("role/update", { data: { name } }).then((r) => ok<Role>(r));

const createModule = (api: APIRequestContext, code: string) =>
  api.post("module/update", { data: { name: `E2E module ${code}`, code } }).then((r) => ok<Module>(r));

const systemResource = async (api: APIRequestContext, code: string) => {
  const page = await ok<Paged<Resource>>(await api.get("resource/list", { params: { keyword: code, limit: 50 } }));
  const found = page.items.find((r) => r.code === code);
  expect(found, `thiếu resource ${code} (Flyway V4 đã chạy chưa?)`).toBeTruthy();
  return found!;
};

const setPermission = (api: APIRequestContext, roleId: number, resourceId: number, actions: string[]) =>
  api
    .post("permission/update", { data: [{ roleId, resourceId, actions: JSON.stringify(actions) }] })
    .then((r) => ok<number>(r));

test.describe("API", () => {
  test("TC-01 module: tạo, sửa, trùng code, gán tài nguyên, xoá trả tài nguyên về chưa phân module", async ({ api }) => {
    const code = `E2E_MOD_${uid()}`;
    const created = await createModule(api, code);
    expect(created).toMatchObject({ code, active: 1 });

    await fail(await api.post("module/update", { data: { name: "x", code } }), 400, "Mã module đã tồn tại");

    const updated = await ok<Module>(
      await api.post("module/update", { data: { ...created, name: "E2E đổi tên", active: 0 } })
    );
    expect(updated).toMatchObject({ id: created.id, name: "E2E đổi tên", active: 0 });

    const got = await ok<Module>(await api.get("module/get", { params: { id: created.id } }));
    expect(got.name).toBe("E2E đổi tên");

    const list = await ok<Paged<Module>>(await api.get("module/list", { params: { keyword: code } }));
    expect(list.items.map((m) => m.code)).toEqual([code]);

    const res = await createResource(api, `E2E_RES_${uid()}`);
    const unassigned = await ok<Paged<Resource>>(
      await api.get("resource/list", { params: { unassigned: true, keyword: res.code } })
    );
    expect(unassigned.total).toBe(1);

    expect(await ok<number>(await api.post(`module/assign-resources/${created.id}`, { data: [res.id] }))).toBe(1);
    const inModule = await ok<Paged<Resource>>(await api.get("resource/list", { params: { moduleId: created.id } }));
    expect(inModule.items.map((r) => r.id)).toEqual([res.id]);

    expect(await ok<number>(await api.post(`module/delete/${created.id}`))).toBe(1);
    const after = await ok<Resource>(await api.get("resource/get", { params: { id: res.id } }));
    expect(after.moduleId).toBeNull();
    await fail(await api.get("module/get", { params: { id: created.id } }), 404);

    await ok(await api.post(`resource/delete/${res.id}`));
  });

  test("TC-02 tài nguyên: tạo, trùng code, sửa, không xoá / đổi code tài nguyên hệ thống", async ({ api }) => {
    const code = `E2E_RES_${uid()}`;
    const created = await createResource(api, code);
    expect(JSON.parse(created.actions)).toEqual(["VIEW", "ADD"]);
    expect(created.active).toBe(1);

    await fail(
      await api.post("resource/update", { data: { name: "x", code, uri: "/x/", actions: "[]" } }),
      400,
      "Mã tài nguyên đã tồn tại"
    );

    const updated = await ok<Resource>(
      await api.post("resource/update", { data: { ...created, actions: '["VIEW"]', active: 0 } })
    );
    expect(JSON.parse(updated.actions)).toEqual(["VIEW"]);
    expect(updated.active).toBe(0);

    const role = await systemResource(api, "ROLE");
    await fail(await api.post(`resource/delete/${role.id}`), 400, "Không thể xoá tài nguyên hệ thống");
    const kept = await ok<Resource>(
      await api.post("resource/update", { data: { ...role, code: "HACK", uri: "/hack/" } })
    );
    expect(kept).toMatchObject({ code: "ROLE", uri: "/role/" });

    expect(await ok<number>(await api.post(`resource/delete/${created.id}`))).toBe(1);
    await fail(await api.get("resource/get", { params: { id: created.id } }), 404, "Dữ liệu không tồn tại");
  });

  test("TC-03 chức vụ: tạo, trùng tên, chỉ một mặc định, không xoá chức vụ đang có tài khoản", async ({ api }) => {
    const name = `E2E chức vụ ${uid()}`;
    const created = await createRole(api, name);
    expect(created).toMatchObject({ name, isDefault: 0, isOperator: 0 });

    await fail(await api.post("role/update", { data: { name } }), 400, "Tên chức vụ đã tồn tại");

    // Đặt mặc định → chức vụ mặc định cũ ("Khách hàng", migration V5) bị bỏ cờ; trả lại ngay sau đó,
    // nếu không khách tự đăng ký sẽ bị gán nhầm role này
    await ok(await api.post("role/update", { data: { ...created, isDefault: 1 } }));
    const roles = await ok<Paged<Role>>(await api.get("role/list", { params: { limit: 200 } }));
    expect(roles.items.filter((r) => r.isDefault === 1).map((r) => r.id)).toEqual([created.id]);
    const customer = roles.items.find((r) => r.name === "Khách hàng")!;
    await ok(await api.post("role/update", { data: { ...customer, isDefault: 1 } }));

    await fail(
      await api.post(`role/delete/${NOACCESS_ROLE_ID}`),
      400,
      "Chức vụ đang được gán cho tài khoản, không thể xoá"
    );
    expect(await ok<number>(await api.post(`role/delete/${created.id}`))).toBe(1);
    await fail(await api.get("role/get", { params: { id: created.id } }), 404);
  });

  test("TC-04 cấp quyền có hiệu lực ngay, bỏ action tài nguyên không hỗ trợ, gỡ quyền thì 403", async ({ api, apiAs }) => {
    const noaccess = await apiAs(ACCOUNTS.noaccess);
    const role = await systemResource(api, "ROLE");
    await fail(await noaccess.get("role/list"), 403);

    try {
      expect(await setPermission(api, NOACCESS_ROLE_ID, role.id, ["VIEW", "EXPORT"])).toBe(1);
      const matrix = await ok<Resource[]>(
        await api.get("permission/role", { params: { roleId: NOACCESS_ROLE_ID } })
      );
      const row = matrix.find((r) => r.id === role.id)!;
      expect(JSON.parse(row.grantedActions!)).toEqual(["VIEW"]);
      expect(matrix.every((r) => r.grantedActions !== undefined)).toBe(true);

      await ok(await noaccess.get("role/list"));
      await fail(await noaccess.post("role/update", { data: { name: "x" } }), 403);
      const own = await ok<{ code: string; actions: string }[]>(await noaccess.get("permission/resource"));
      expect(own.map((r) => r.code)).toContain("ROLE");
    } finally {
      await setPermission(api, NOACCESS_ROLE_ID, role.id, []);
    }
    await fail(await noaccess.get("role/list"), 403);
    await fail(await api.get("permission/role", { params: { roleId: 999999 } }), 404);
  });

  test("TC-05 tài khoản không quyền bị 403 ở mọi endpoint quản trị phân quyền", async ({ apiAs }) => {
    const noaccess = await apiAs(ACCOUNTS.noaccess);
    for (const path of ["module/list", "resource/list", "role/list"]) {
      await fail(await noaccess.get(path), 403);
    }
    await fail(await noaccess.get("permission/role", { params: { roleId: 1 } }), 403);
    await fail(await noaccess.post("permission/update", { data: [] }), 403);
    await fail(await noaccess.post("module/delete/1"), 403);
  });
});

async function openRowMenu(page: Page, name: string) {
  await page.getByRole("button", { name: `Thao tác ${name}` }).click();
}

test.describe("Giao diện", () => {
  test("TC-10 sidebar có nhóm Hệ thống; tài khoản không quyền không thấy và bị từ chối", async ({ authedPage, browser }) => {
    await authedPage.goto("/admin");
    for (const title of ["Chức vụ", "Phân quyền", "Tài nguyên", "Module"]) {
      await expect(authedPage.getByRole("link", { name: title, exact: true })).toBeVisible();
    }
    await authedPage.getByRole("link", { name: "Chức vụ", exact: true }).click();
    await expect(authedPage).toHaveURL(/\/admin\/chuc-vu$/);
    // Lần đầu vite dev biên dịch route mới có thể quá 5s
    await expect(authedPage.getByRole("heading", { name: "Chức vụ", exact: true })).toBeVisible({
      timeout: 15_000
    });
    await docShot(authedPage, "01-chuc-vu");

    const context = await browser.newContext();
    try {
      const other = await context.newPage();
      await signInAs(other, ACCOUNTS.noaccess);
      await other.goto("/admin");
      await expect(other.getByText("Chọn chức năng ở thanh bên để bắt đầu.")).toBeVisible();
      await expect(other.getByText("Hệ thống", { exact: true })).toHaveCount(0);
      await expect(other.getByRole("link", { name: "Phân quyền", exact: true })).toHaveCount(0);
      await other.goto("/admin/chuc-vu");
      await expect(other.getByRole("heading", { name: "Truy cập bị từ chối" })).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("TC-11 chức vụ: validate tên, tạo, sửa, lỗi trùng tên, xoá", async ({ authedPage: page, api }) => {
    const name = `E2E CV ${uid()}`;
    await page.goto("/admin/chuc-vu");
    await page.getByRole("button", { name: "Thêm chức vụ" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Tạo mới chức vụ" })).toBeVisible();
    await dialog.getByRole("button", { name: "Tạo mới" }).click();
    await expect(dialog.getByText("Vui lòng nhập tên chức vụ")).toBeVisible();

    await dialog.getByLabel("Tên chức vụ").fill(name);
    await dialog.getByRole("button", { name: "Tạo mới" }).click();
    await expect(page.getByText("Tạo chức vụ thành công")).toBeVisible();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Bộ lọc" }).click();
    await page.getByLabel("Tìm kiếm").fill(name);
    await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();

    // Trùng tên: message backend hiện qua toast, dialog vẫn mở
    await page.getByRole("button", { name: "Thêm chức vụ" }).click();
    await dialog.getByLabel("Tên chức vụ").fill(name);
    await dialog.getByRole("button", { name: "Tạo mới" }).click();
    await expect(page.getByText("Tên chức vụ đã tồn tại")).toBeVisible();
    await dialog.getByRole("button", { name: "Hủy" }).click();

    await openRowMenu(page, name);
    await page.getByRole("menuitem", { name: "Chỉnh sửa" }).click();
    await dialog.getByLabel("Tên chức vụ").fill(`${name} sửa`);
    await dialog.getByRole("button", { name: "Cập nhật" }).click();
    await expect(page.getByText("Cập nhật chức vụ thành công")).toBeVisible();

    await page.getByLabel("Tìm kiếm").fill(`${name} sửa`);
    await openRowMenu(page, `${name} sửa`);
    await page.getByRole("menuitem", { name: "Xóa" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Xóa" }).click();
    await expect(page.getByText("Xóa chức vụ thành công")).toBeVisible();

    const left = await ok<Paged<Role>>(await api.get("role/list", { params: { keyword: name } }));
    expect(left.total).toBe(0);
  });

  test("TC-12 tài nguyên: validate code / URI / hành động, tạo, tắt kích hoạt, xoá", async ({ authedPage: page, api }) => {
    const code = `E2E_UI_${uid()}`;
    await page.goto("/admin/tai-nguyen");
    await expect(page.getByRole("heading", { name: "Tài nguyên", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Thêm tài nguyên" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Tên tài nguyên").fill("E2E tài nguyên giao diện");
    await dialog.getByLabel("Code").fill(code);
    await dialog.getByLabel("URI").fill("sai-dinh-dang");
    await dialog.getByLabel("Hành động VIEW").uncheck();
    await dialog.getByRole("button", { name: "Tạo mới" }).click();
    await expect(dialog.getByText("URI có dạng /ten-tai-nguyen/ (chữ thường, số, dấu -)")).toBeVisible();
    await expect(dialog.getByText("Chọn ít nhất một hành động")).toBeVisible();

    const uri = `/${code.toLowerCase().replace(/_/g, "-")}/`;
    await dialog.getByLabel("URI").fill(uri);
    await dialog.getByLabel("Hành động VIEW").check();
    await dialog.getByLabel("Hành động UPDATE").check();
    await dialog.getByRole("button", { name: "Tạo mới" }).click();
    await expect(page.getByText("Tạo tài nguyên thành công")).toBeVisible();

    await page.getByRole("button", { name: "Bộ lọc" }).click();
    await page.getByLabel("Tìm kiếm").fill(code);
    const row = page.getByRole("row").filter({ hasText: code });
    await expect(row).toHaveCount(1);
    await expect(row.getByText("Chưa phân module")).toBeVisible();
    await docShot(page, "03-tai-nguyen");

    await row.getByRole("switch", { name: "Bật hoặc tắt tài nguyên E2E tài nguyên giao diện" }).click();
    await expect(page.getByText("Cập nhật tài nguyên thành công")).toBeVisible();
    const saved = await ok<Paged<Resource>>(await api.get("resource/list", { params: { keyword: code } }));
    expect(saved.items[0]).toMatchObject({ code, uri, active: 0 });
    expect(JSON.parse(saved.items[0].actions)).toEqual(["VIEW", "UPDATE"]);

    await openRowMenu(page, "E2E tài nguyên giao diện");
    await page.getByRole("menuitem", { name: "Xóa" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Xóa" }).click();
    await expect(page.getByText("Xóa tài nguyên thành công")).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  test("TC-13 module: tạo, gán tài nguyên chưa phân module, xoá", async ({ authedPage: page, api }) => {
    const code = `E2E_UIMOD_${uid()}`;
    const res = await createResource(api, `E2E_ASSIGN_${uid()}`);
    try {
      await page.goto("/admin/module");
      await page.getByRole("button", { name: "Thêm module" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Tên module").fill(`E2E module ${code}`);
      await dialog.getByLabel("Code").fill("co dau cach");
      await dialog.getByRole("button", { name: "Tạo mới" }).click();
      await expect(dialog.getByText("Code chỉ gồm chữ in hoa, số và dấu _")).toBeVisible();
      await dialog.getByLabel("Code").fill(code);
      await dialog.getByRole("button", { name: "Tạo mới" }).click();
      await expect(page.getByText("Tạo module thành công")).toBeVisible();

      await page.getByRole("button", { name: "Bộ lọc" }).click();
      await page.getByLabel("Tìm kiếm").fill(code);
      await openRowMenu(page, `E2E module ${code}`);
      await page.getByRole("menuitem", { name: "Gán tài nguyên" }).click();
      const assign = page.getByRole("dialog");
      await assign.getByLabel("Tìm kiếm tài nguyên").fill(res.code);
      await assign.getByRole("checkbox", { name: `Chọn ${res.name}` }).check();
      await assign.getByRole("button", { name: "Gán (1)" }).click();
      await expect(page.getByText("Đã gán 1 tài nguyên vào module")).toBeVisible();

      const after = await ok<Resource>(await api.get("resource/get", { params: { id: res.id } }));
      expect(after.moduleId).not.toBeNull();

      await openRowMenu(page, `E2E module ${code}`);
      await page.getByRole("menuitem", { name: "Xóa" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Xóa" }).click();
      await expect(page.getByText("Xóa module thành công")).toBeVisible();
    } finally {
      await api.post(`resource/delete/${res.id}`);
    }
  });

  test("TC-14 phân quyền: mở từ trang chức vụ, tick ô lưu ngay, chức vụ toàn quyền chỉ xem", async ({ authedPage: page, api }) => {
    const role = await createRole(api, `E2E PQ ${uid()}`);
    const res = await createResource(api, `E2E_PQ_${uid()}`, '["VIEW","ADD","UPDATE"]');
    try {
      await page.goto("/admin/chuc-vu");
      await page.getByRole("button", { name: "Bộ lọc" }).click();
      await page.getByLabel("Tìm kiếm").fill(role.name);
      await openRowMenu(page, role.name);
      await page.getByRole("menuitem", { name: "Phân quyền" }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/phan-quyen\\?roleId=${role.id}`));
      await expect(page.getByRole("heading", { name: "Phân quyền", exact: true })).toBeVisible();
      await expect(page.getByRole("combobox", { name: "Chức vụ" })).toHaveText(role.name);

      const view = page.getByRole("checkbox", { name: `VIEW ${res.code}` });
      await expect(view).not.toBeChecked();
      // click + toBeChecked (không dùng check()): trạng thái đổi sau một lượt render
      await view.click();
      await expect(view).toBeChecked();
      await expect(page.getByText("Cập nhật phân quyền thành công")).toBeVisible();
      // DELETE không được tài nguyên hỗ trợ → không có ô
      await expect(page.getByRole("checkbox", { name: `DELETE ${res.code}` })).toHaveCount(0);

      // "Tất cả" đang ở trạng thái nửa chừng (mới có VIEW) → bấm là cấp đủ
      await page.getByRole("checkbox", { name: `Tất cả ${res.code}` }).click();
      await expect(page.getByRole("checkbox", { name: `UPDATE ${res.code}` })).toBeChecked();
      await expect(page.getByRole("checkbox", { name: `ADD ${res.code}` })).toBeChecked();
      await expect(page.getByRole("checkbox", { name: `VIEW ${res.code}` })).toBeEnabled();
      await docShot(page, "02-phan-quyen");

      const matrix = await ok<Resource[]>(await api.get("permission/role", { params: { roleId: role.id } }));
      expect(JSON.parse(matrix.find((r) => r.id === res.id)!.grantedActions!)).toEqual(["VIEW", "ADD", "UPDATE"]);

      await page.getByRole("combobox", { name: "Chức vụ" }).click();
      await page.getByRole("option", { name: "Quản trị (toàn quyền)" }).click();
      await expect(page.getByText("Chức vụ toàn quyền")).toBeVisible();
      await expect(page.getByRole("checkbox", { name: `VIEW ${res.code}` })).toBeDisabled();
    } finally {
      await api.post(`resource/delete/${res.id}`);
      await api.post(`role/delete/${role.id}`);
    }
  });
});
