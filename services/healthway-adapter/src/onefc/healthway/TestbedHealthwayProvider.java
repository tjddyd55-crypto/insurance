package onefc.healthway;
import java.util.Map;
public final class TestbedHealthwayProvider extends ConfiguredHealthwayProvider {
    public TestbedHealthwayProvider(Map<String,String> config) throws Exception { super(config); }
    public String name() { return "testbed"; }
}
