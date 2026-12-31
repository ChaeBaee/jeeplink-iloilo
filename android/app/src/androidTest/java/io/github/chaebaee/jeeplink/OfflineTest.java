package io.github.chaebaee.jeeplink;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.fail;

import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class OfflineTest {
    private String evaluate(ActivityScenario<MainActivity> app, String script) throws Exception {
        ArrayBlockingQueue<String> result = new ArrayBlockingQueue<>(1);
        app.onActivity(activity -> {
            WebView planner = activity.getWindow().getDecorView().findViewWithTag("planner");
            planner.evaluateJavascript(script, value -> result.offer(value == null ? "null" : value));
        });
        return result.poll(5, TimeUnit.SECONDS);
    }

    @Test
    public void planWithoutNetwork() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            long deadline = SystemClock.elapsedRealtime() + 30000;
            while (!"true".equals(evaluate(app, "!!document.querySelector('#cards .trip')"))) {
                if (SystemClock.elapsedRealtime() >= deadline) fail("Planner did not load");
                SystemClock.sleep(250);
            }
            assertEquals("true", evaluate(app, """
                (() => {
                    const form = document.querySelector('#search');
                    form.elements.origin.value = 'c-gtpavia';
                    form.elements.destination.value = 'c-sm';
                    form.elements.passenger.value = 'student';
                    form.elements.date.value = '2026-12-31';
                    form.requestSubmit();
                    const first = () => document.querySelector('.trip .total').textContent;
                    const modern = first();
                    document.querySelector('[data-vehicle=traditional]').click();
                    return modern.includes('17.25') && first().includes('14.50')
                        && document.querySelector('#map path') !== null
                        && document.querySelector('#reconnect').hidden;
                })()
                """));
            assertEquals("true", evaluate(app, """
                (() => {
                    const theme = document.querySelector('#theme');
                    const before = document.documentElement.dataset.bsTheme;
                    theme.click();
                    const after = document.documentElement.dataset.bsTheme;
                    const form = document.querySelector('#search');
                    form.elements.origin.value = 'c-ui';
                    form.elements.destination.value = 'c-molo';
                    form.elements.passenger.value = 'regular';
                    document.querySelector('[data-vehicle=modern]').click();
                    const option = document.querySelector('.walk-card');
                    option.querySelector('summary').click();
                    return before !== after && after === localStorage.getItem('jeeplink-theme')
                        && option.textContent.includes('Iloilo Central Market')
                        && option.textContent.includes('2.50');
                })()
                """));
            assertEquals("true", evaluate(app, "!!document.querySelector('#map .walk-path')"));
        }
    }
}
