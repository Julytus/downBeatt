package vn.aeoc.authenticate.service.auth;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import org.junit.jupiter.api.Test;
import vn.aeoc.authenticate.repository.auth.ModuleRepository;
import vn.aeoc.authenticate.repository.auth.PermissionRepository;
import vn.aeoc.authenticate.repository.auth.ResourceRepository;
import vn.aeoc.authenticate.repository.auth.RoleRepository;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.entity.data.mysql.auth.Module;
import vn.aeoc.entity.data.mysql.auth.Permission;
import vn.aeoc.entity.data.mysql.auth.Resource;
import vn.aeoc.entity.data.mysql.auth.Role;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Quy tắc nghiệp vụ của các trang phân quyền: module, tài nguyên, chức vụ, cấp quyền. */
class PhanQuyenServiceTest {
    private final QueryExecutor executor = new QueryExecutor(Runnable::run);

    private final ResourceRepository resourceRepository = mock(ResourceRepository.class);
    private final ResourceService resourceService = new ResourceService(resourceRepository, executor);

    private final ModuleRepository moduleRepository = mock(ModuleRepository.class);
    private final ModuleService moduleService = new ModuleService(moduleRepository, resourceService, executor);

    private final RoleRepository roleRepository = mock(RoleRepository.class);
    private final RoleService roleService = new RoleService(roleRepository, executor);

    private final PermissionRepository permissionRepository = mock(PermissionRepository.class);
    private final Cache<String, Object> authCache = Caffeine.newBuilder().build();
    private final PermissionService permissionService =
            new PermissionService(permissionRepository, roleRepository, resourceService, authCache, executor);

    // ---- tài nguyên ----

    @Test void systemResourceCannotBeDeleted() {
        when(resourceRepository.getById(1)).thenReturn(resource(1, "ROLE", "[\"VIEW\"]"));
        assertBadRequest(() -> resourceService.delete(1), "Không thể xoá tài nguyên hệ thống");
        verify(resourceRepository, never()).delete(anyInt());
    }

    @Test void systemResourceKeepsCodeAndUriOnUpdate() {
        Resource current = resource(1, "ROLE", "[\"VIEW\"]");
        current.setUri("/role/");
        when(resourceRepository.getById(1)).thenReturn(current);
        Resource request = resource(1, "HACK", "[\"VIEW\"]");
        request.setUri("/hack/");
        resourceService.upsert(request);
        verify(resourceRepository).updateResource(argThat(r -> "ROLE".equals(r.getCode()) && "/role/".equals(r.getUri())));
    }

    @Test void duplicateResourceCodeRejectedOnCreate() {
        when(resourceRepository.existsByCode("LUT", null)).thenReturn(true);
        assertBadRequest(() -> resourceService.upsert(resource(null, " LUT ", "[]")), "Mã tài nguyên đã tồn tại");
        verify(resourceRepository, never()).insertReturning(any());
    }

    @Test void missingResourceIs404() {
        assertThatThrownBy(() -> resourceService.get(99)).isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
    }

    // ---- module ----

    @Test void deletingModuleUnassignsItsResourcesFirst() {
        Module module = new Module();
        module.setId(3);
        when(moduleRepository.getById(3)).thenReturn(module);
        moduleService.delete(3);
        verify(resourceRepository).clearModule(3);
        verify(moduleRepository).delete(3);
    }

    @Test void duplicateModuleCodeRejected() {
        Module request = new Module();
        request.setCode("SYSTEM");
        when(moduleRepository.existsByCode("SYSTEM", null)).thenReturn(true);
        assertBadRequest(() -> moduleService.upsert(request), "Mã module đã tồn tại");
    }

    // ---- chức vụ ----

    @Test void roleWithUsersCannotBeDeleted() {
        when(roleRepository.getById(2)).thenReturn(role(2, 0));
        when(roleRepository.countUsers(2)).thenReturn(1);
        assertBadRequest(() -> roleService.delete(2), "Chức vụ đang được gán cho tài khoản, không thể xoá");
        verify(roleRepository, never()).delete(anyInt());
    }

    @Test void settingDefaultRoleClearsOtherDefaults() {
        Role request = role(null, 1);
        request.setName("Biên tập");
        when(roleRepository.insertReturning(any())).thenReturn(role(5, 1));
        roleService.upsert(request);
        verify(roleRepository).clearDefaultExcept(5);
    }

    @Test void duplicateRoleNameRejected() {
        Role request = role(null, 0);
        request.setName("Quản trị");
        when(roleRepository.existsByName("Quản trị", null)).thenReturn(true);
        assertBadRequest(() -> roleService.upsert(request), "Tên chức vụ đã tồn tại");
    }

    // ---- cấp quyền ----

    @Test void grantKeepsOnlySupportedActionsAndInvalidatesCache() {
        authCache.put("auth:permission:role:2:uri:/lut/:action:VIEW", 0L);
        when(roleRepository.getById(2)).thenReturn(role(2, 0));
        when(resourceRepository.getById(7)).thenReturn(resource(7, "LUT", "[\"VIEW\",\"ADD\"]"));

        permissionService.update(List.of(permission(2, 7, "[\"VIEW\",\"DELETE\",\"VIEW\"]")));

        verify(permissionRepository).insertReturning(argThat(p ->
                p.getRoleId() == 2 && p.getResourceId() == 7 && "[\"VIEW\"]".equals(p.getActions())));
        assertThat(authCache.asMap()).isEmpty();
    }

    @Test void emptyActionsDeletesExistingRow() {
        when(roleRepository.getById(2)).thenReturn(role(2, 0));
        when(resourceRepository.getById(7)).thenReturn(resource(7, "LUT", "[\"VIEW\"]"));
        Permission current = permission(2, 7, "[\"VIEW\"]");
        current.setId(11);
        when(permissionRepository.getByRoleAndResource(2, 7)).thenReturn(current);

        permissionService.update(List.of(permission(2, 7, "[]")));

        verify(permissionRepository).delete(11);
        verify(permissionRepository, never()).insertReturning(any());
    }

    @Test void previouslyGrantedUnsupportedActionCanStillBeKept() {
        when(roleRepository.getById(2)).thenReturn(role(2, 0));
        when(resourceRepository.getById(7)).thenReturn(resource(7, "LUT", "[\"VIEW\"]"));
        Permission current = permission(2, 7, "[\"VIEW\",\"EXPORT\"]");
        current.setId(11);
        when(permissionRepository.getByRoleAndResource(2, 7)).thenReturn(current);

        permissionService.update(List.of(permission(2, 7, "[\"EXPORT\"]")));

        verify(permissionRepository).updateActions(eq(11), eq("[\"EXPORT\"]"));
    }

    @Test void grantForMissingRoleIs404() {
        assertThatThrownBy(() -> permissionService.update(List.of(permission(99, 7, "[\"VIEW\"]"))))
                .isInstanceOf(AppException.class)
                .extracting(e -> ((AppException) e).getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
    }

    @Test void matrixMarksUngrantedResourcesWithEmptyArray() {
        when(roleRepository.getById(2)).thenReturn(role(2, 0));
        when(resourceRepository.listAll()).thenReturn(List.of(resource(7, "LUT", "[\"VIEW\"]"), resource(8, "ORDER", "[\"VIEW\"]")));
        when(permissionRepository.listByRole(2)).thenReturn(List.of(permission(2, 7, "[\"VIEW\"]")));

        List<Resource> matrix = permissionService.listForRole(2);

        assertThat(matrix).extracting(Resource::getGrantedActions).containsExactly("[\"VIEW\"]", "[]");
    }

    // ---- helpers ----

    private static Resource resource(Integer id, String code, String actions) {
        Resource r = new Resource();
        r.setId(id);
        r.setCode(code);
        r.setName(code);
        r.setActions(actions);
        return r;
    }

    private static Role role(Integer id, int isDefault) {
        Role r = new Role();
        r.setId(id);
        r.setIsDefault(isDefault);
        r.setIsOperator(0);
        return r;
    }

    private static Permission permission(Integer roleId, Integer resourceId, String actions) {
        Permission p = new Permission();
        p.setRoleId(roleId);
        p.setResourceId(resourceId);
        p.setActions(actions);
        return p;
    }

    private static void assertBadRequest(Runnable action, String message) {
        assertThatThrownBy(action::run).isInstanceOf(AppException.class)
                .hasMessage(message)
                .extracting(e -> ((AppException) e).getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
    }
}
