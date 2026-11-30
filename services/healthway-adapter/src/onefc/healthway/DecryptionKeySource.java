package onefc.healthway;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermission;
import java.util.*;

/**
 * PG-SDK-0201 decryptionKey ("활용서비스 RSA 개인키", SDK 기술가이드 p.26·p.34·p.40) is held ONLY by the adapter.
 * The Node app never receives or forwards it. Loaded from a 0600/0400 file so it never appears in env dumps or logs.
 */
final class DecryptionKeySource {
    static final String FILE_ENV = "HEALTHWAY_DECRYPTION_KEY_FILE";
    private DecryptionKeySource() {}
    /** @return the key, or null when not configured. Throws (fail closed) on an unsafe or inline configuration. */
    static String load(Map<String,String> env) throws Exception {
        if (env.containsKey("HEALTHWAY_DECRYPTION_KEY"))
            throw new IllegalStateException("inline decryption key env is not allowed; use " + FILE_ENV);
        String file = env.get(FILE_ENV);
        if (file == null || file.isEmpty()) return null;
        Path path = Paths.get(file);
        if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) throw new IllegalStateException("decryption key file missing");
        try {
            Set<PosixFilePermission> perms = Files.getPosixFilePermissions(path);
            for (PosixFilePermission p : perms)
                if (p.name().startsWith("GROUP_") || p.name().startsWith("OTHERS_"))
                    throw new IllegalStateException("decryption key file must not be group/other accessible");
        } catch (UnsupportedOperationException ignored) { /* non-POSIX FS: rely on host ACLs */ }
        String key = new String(Files.readAllBytes(path), StandardCharsets.UTF_8).trim();
        if (key.isEmpty()) throw new IllegalStateException("decryption key file empty");
        return key;
    }
    /** App sends exactly one documented argument (resultData); the adapter appends its own decryptionKey. */
    static Object[] args0201(com.fasterxml.jackson.databind.JsonNode request, String decryptionKey) {
        com.fasterxml.jackson.databind.JsonNode params = request.path("args");
        if (!params.isArray() || params.size() != 1 || !params.get(0).isTextual())
            throw new IllegalArgumentException("PG-SDK-0201 accepts only [resultData]; the decryption key never comes from the caller");
        String resultData = params.get(0).asText();
        if (resultData.isEmpty() || resultData.length() > 16384) throw new IllegalArgumentException("invalid resultData");
        if (decryptionKey == null) throw new IllegalStateException("decryption key not configured");
        return new Object[] { resultData, decryptionKey };
    }
}
