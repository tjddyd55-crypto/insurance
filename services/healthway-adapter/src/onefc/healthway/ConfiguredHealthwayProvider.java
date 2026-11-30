package onefc.healthway;
import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.*;
import java.util.Map;
/** Config boundary only. Real calls remain disabled until approved testbed integration is verified. */
abstract class ConfiguredHealthwayProvider implements HealthwayProvider {
    final Map<String,String> config;
    /** Adapter-held PG-SDK-0201/0029 decryption key; never returned, logged or accepted from the app. */
    private final String decryptionKey;
    ConfiguredHealthwayProvider(Map<String,String> config) throws Exception { this.config = config; this.decryptionKey = DecryptionKeySource.load(config); }
    final boolean decryptionKeyConfigured() { return decryptionKey != null; }
    public JsonNode call(String id, JsonNode request) {
        // Still gated: no testbed/production SDK call is made until the approved testbed integration is verified.
        String path = config.get("HEALTHWAY_MYMD_PROPERTIES");
        boolean configured = path != null && Files.isRegularFile(Paths.get(path));
        throw new IllegalStateException(name() + " not configured / not enabled: approved properties, tester ID, datasets, encryption key pair, callback and signature provider require verification" + (configured ? " (properties mounted)" : ""));
    }
}
