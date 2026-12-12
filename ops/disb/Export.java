import org.apache.lucene.index.*;
import org.apache.lucene.store.FSDirectory;
import org.apache.lucene.document.Document;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;

/**
 * Dumps the branded medicines in the NRCeS Drug Information Service Bundle's
 * index (Data/data/medicine) to a TSV the backend searches in memory
 * (NATIONAL_INDEX_FILE). DISB itself only looks medicines up by code.
 * Usage: java -cp lucene-core.jar Export.java <DISB Data/data dir> <out.tsv>
 */
public class Export {
  static final String[] F = { "medicineSctid", "medicineName", "brand.brandName", "manufacturer.manufacturerName", "generic.sctid", "generic.genericName", "lastUpdatedon" };
  public static void main(String[] a) throws Exception {
    Path tmp = Paths.get(a[1] + ".tmp");
    int n = 0;
    try (DirectoryReader r = DirectoryReader.open(FSDirectory.open(Paths.get(a[0], "medicine")));
         Writer w = new BufferedWriter(new OutputStreamWriter(new FileOutputStream(tmp.toFile()), StandardCharsets.UTF_8))) {
      w.write(String.join("\t", F) + "\n");
      StoredFields sf = r.storedFields();
      var live = MultiBits.getLiveDocs(r);
      for (int i = 0; i < r.maxDoc(); i++) {
        if (live != null && !live.get(i)) continue;
        Document d = sf.document(i);
        StringBuilder sb = new StringBuilder();
        for (int k = 0; k < F.length; k++) {
          String v = d.get(F[k]);
          if (k > 0) sb.append('\t');
          sb.append(v == null ? "" : v.replaceAll("[\\t\\r\\n]+", " ").trim());
        }
        w.write(sb.append('\n').toString());
        n++;
      }
    }
    Files.move(tmp, Paths.get(a[1]), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    System.out.println(n + " medicines -> " + a[1]);
  }
}
