package onefc.healthway;
import java.util.Map;
public final class ProductionHealthwayProvider extends ConfiguredHealthwayProvider {
    public ProductionHealthwayProvider(Map<String,String> config) throws Exception { super(config); }
    public String name() { return "production"; }
}
