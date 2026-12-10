import Foundation
import Security

// Token bytes travel only over local pipes, never command-line arguments.
let arguments = Array(CommandLine.arguments.dropFirst())
let slot: String? = arguments.count == 2 ? UUID(uuidString: arguments[1])?.uuidString : nil
guard arguments.count == 1 || (arguments.count == 2 && slot != nil) else { exit(2) }
let base: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: slot == nil ? "local.codex.sjtu-canvas" : "local.hyperknow.sjtu-canvas",
    kSecAttrAccount as String: slot ?? "oc.sjtu.edu.cn",
    kSecAttrSynchronizable as String: false
]
func fail(_ status: OSStatus) -> Never {
    fputs("Keychain operation failed (\(status)).\n", stderr)
    exit(1)
}
switch arguments.first {
case "read":
    var query = base
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    guard status == errSecSuccess, let data = result as? Data else { fail(status) }
    FileHandle.standardOutput.write(data)
case "save":
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard !data.isEmpty, data.count < 8192 else { exit(2) }
    let update = [kSecValueData as String: data]
    var status = SecItemUpdate(base as CFDictionary, update as CFDictionary)
    if status == errSecItemNotFound {
        var entry = base
        entry[kSecValueData as String] = data
        entry[kSecAttrLabel as String] = slot == nil ? "SJTU Canvas — local Codex queries" : "学习助手 · 交大 Canvas"
        status = SecItemAdd(entry as CFDictionary, nil)
    }
    guard status == errSecSuccess else { fail(status) }
case "delete" where slot != nil:
    let status = SecItemDelete(base as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { fail(status) }
default:
    fputs("Invalid keychain operation.\n", stderr)
    exit(2)
}
