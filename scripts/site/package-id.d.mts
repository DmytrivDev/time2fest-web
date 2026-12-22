export declare const PACKAGE_ID_FILE: string;
export type PackageId = { commit: string; dirty: boolean; builtAt: string; files: number; sha256: string };
export declare function packageHash(dir: string): { hash: string; files: number };
export declare function writePackageId(dir: string, o: { commit: string; dirty?: boolean; builtAt?: string }): PackageId;
export declare function readPackageId(dir: string): PackageId | null;
export declare function verifyPackageId(dir: string): { ok: true; id: PackageId } | { ok: false; reason: string };
export declare function gitState(cwd: string): { commit: string; dirty: boolean };
